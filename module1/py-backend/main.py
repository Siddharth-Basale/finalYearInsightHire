# main.py (updated with proper ID management)
import os
import json
import logging
import tempfile
import re
from uuid import uuid4
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, Optional
from bson import ObjectId

from fastapi import FastAPI, UploadFile, File, HTTPException, status, Request, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo import MongoClient
from dotenv import load_dotenv
from typing import List, Dict, Any
import jwt  # Make sure you have pyjwt installed: pip install pyjwt
import emails

# --- Services ---
from services.resumeParser import extract_text_from_pdf, parse_resume_with_genai
from services.vectoriser import pinecone_vectoriser
from services.retrival import CandidateRetrievalPipeline
from services.project_retrieval import ProjectRetrievalPipeline
from services.models import (
    ProjectRegisterRequest,
    ProjectUpdateRequest,
    ProjectResponse,
    CandidateRegisterRequest,
    CandidateUpdateRequest,
    CandidateResponse,
    GetRankedCandidatesRequest,
    GetRankedCandidatesResponse,
    RelevantProjectsResponse,
    ParseResumeResponse,
    CandidateSummaryResponse,
    InterviewScheduleRequest,
    InterviewRescheduleRequest,
    InterviewResponse,
    ShortlistedCandidateResponse,
    InterviewListResponse,
    ShortlistedListResponse,
    InterviewActionResponse,
    CandidateVectorsResponse
)


# ------------------------------------------------------------
# Environment + Logging setup
# ------------------------------------------------------------
from dotenv import load_dotenv
import os

load_dotenv()

OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
JWT_SECRET = os.getenv("JWT_SECRET")


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def sanitize_mongo_name(name: str) -> str:
    """
    Sanitize MongoDB database/collection names by replacing invalid characters.
    MongoDB names cannot contain: '.', ' ', '/', '\\', or null character.
    """
    if not name:
        return name
    # Replace invalid characters with underscore
    invalid_chars = ['.', ' ', '/', '\\', '\x00']
    sanitized = name
    for char in invalid_chars:
        sanitized = sanitized.replace(char, '_')
    # Remove leading/trailing underscores and ensure it's not empty
    sanitized = sanitized.strip('_')
    if not sanitized:
        sanitized = "default"
    return sanitized

MONGO_URI = os.getenv("MONGO_URI")
MONGO_DB_RAW = os.getenv("MONGO_DB", "rag_ats")
MONGO_DB = sanitize_mongo_name(MONGO_DB_RAW)
MONGO_COL_RAW = os.getenv("MONGO_COL", "candidates")
MONGO_COL = sanitize_mongo_name(MONGO_COL_RAW)
DATASET_DIR = os.getenv("DATASET_DIR", "dataset")
os.makedirs(DATASET_DIR, exist_ok=True)

# Log if sanitization occurred
if MONGO_DB_RAW != MONGO_DB:
    logger.warning(f"MongoDB database name sanitized from '{MONGO_DB_RAW}' to '{MONGO_DB}'")
if MONGO_COL_RAW != MONGO_COL:
    logger.warning(f"MongoDB collection name sanitized from '{MONGO_COL_RAW}' to '{MONGO_COL}'")

client = MongoClient(MONGO_URI)
db = client[MONGO_DB]
candidates_col = db[MONGO_COL]
projects_col = db[sanitize_mongo_name(os.getenv("MONGO_PROJECT_COL", "projects"))]
evaluations_col = db[sanitize_mongo_name(os.getenv("MONGO_EVAL_COL", "evaluations"))]
applications_col = db[sanitize_mongo_name(os.getenv("MONGO_APP_COL", "applications"))]
interviews_col = db[sanitize_mongo_name(os.getenv("MONGO_INTERVIEWS_COL", "interviews"))]
# ------------------------------------------------------------
# FastAPI app
# ------------------------------------------------------------
app = FastAPI(
    title="RAG-based ATS API with Pinecone",
    description="API for resume parsing, registration, and vectorization using Pinecone",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3001",
                    "http://localhost:5173",
                    "http://localhost:5174",
                    ],  # Your frontend URLs
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ------------------------------------------------------------
# Health endpoints
# ------------------------------------------------------------
@app.get("/")
async def root():
    return {"message": "RAG-based ATS API with Pinecone running", "status": "healthy"}

@app.get("/health")
async def health_check():
    return {"status": "healthy", "service": "RAG-based ATS API with Pinecone", "version": "2.0.0"}

# ------------------------------------------------------------
# 1. Parse-Resume endpoint (unchanged)
# ------------------------------------------------------------
@app.post("/api/parse-resume", response_model=ParseResumeResponse)
async def parse_resume(file: UploadFile = File(...)):
    """Parse a resume PDF file and return structured JSON data."""
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files are supported",
        )

    temp_file_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as temp_file:
            temp_file_path = temp_file.name
            content = await file.read()
            temp_file.write(content)
            temp_file.flush()

        logger.info(f"Processing resume file: {file.filename}")

        resume_text = extract_text_from_pdf(temp_file_path)
        if not resume_text:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not extract text from PDF.",
            )

        logger.info(f"Extracted {len(resume_text)} characters from PDF")

        parsed_data = parse_resume_with_genai(resume_text)
        if "error" in parsed_data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to parse resume: {parsed_data['error']}",
            )

        logger.info("Resume parsing completed successfully")

        return {
            "success": True,
            "message": "Resume parsed successfully",
            "data": parsed_data,
            "filename": file.filename,
            "text_length": len(resume_text),
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error processing resume: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unexpected error while processing resume: {str(e)}",
        )
    finally:
        if temp_file_path and os.path.exists(temp_file_path):
            try:
                os.unlink(temp_file_path)
            except Exception as e:
                logger.warning(f"Failed to clean up temporary file: {e}")

# ------------------------------------------------------------
# 2. Register confirmed JSON + add to Pinecone (UPDATED with user_id)
# ------------------------------------------------------------
@app.post("/api/register-json", status_code=201, response_model=CandidateResponse)
async def register_json(payload: dict, request: Request):
    """
    Accept confirmed JSON, store in MongoDB, and add to Pinecone incrementally.
    Now includes JWT user_id from authentication.
    """
    try:
        # Extract JWT user_id from request
        user_id = getattr(request.state, 'user_id', None)
        
        # If not found in request state, try to extract from JWT token in cookie
        if not user_id:
            token = request.cookies.get("token")
            if token:
                try:
                    decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                    user_id = (
                        decoded.get("userId") or 
                        decoded.get("user_id") or 
                        decoded.get("id") or
                        decoded.get("userID")
                    )
                except jwt.ExpiredSignatureError:
                    raise HTTPException(status_code=401, detail="Token expired")
                except jwt.InvalidTokenError:
                    raise HTTPException(status_code=401, detail="Invalid token")

        if not user_id:
            raise HTTPException(status_code=401, detail="Authentication required")

        print(f"[INFO] Registering candidate for user_id: {user_id}")

        # Check if candidate already exists with this user_id
        existing_candidate = candidates_col.find_one({"user_id": user_id})
        
        candidate_id = None
        if existing_candidate:
            # Update existing candidate
            candidate_id = existing_candidate["_id"]
            print(f"[OK] Updating existing candidate with ID: {candidate_id} for user_id: {user_id}")
        else:
            # Create new candidate with UUID _id
            candidate_id = str(uuid4())
            print(f"[OK] Creating new candidate with ID: {candidate_id} for user_id: {user_id}")

        # Add to Pinecone FIRST to get vector IDs
        pinecone_result = pinecone_vectoriser.add_candidate(payload, candidate_id)
        
        if not pinecone_result["success"]:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to add candidate to Pinecone: {pinecone_result.get('error', 'Unknown error')}"
            )

        # Prepare MongoDB document
        mongo_doc = {
            "_id": candidate_id,
            "user_id": user_id,  # Store the JWT user_id
            "created_at": datetime.utcnow().isoformat() + "Z",
            "vector_ids": pinecone_result["vector_ids"],
            "pinecone_metadata": pinecone_result["metadata"]
        }
        
        # Merge with the payload data
        mongo_doc.update(payload)

        if existing_candidate:
            # Update existing candidate
            candidates_col.replace_one({"_id": candidate_id}, mongo_doc)
        else:
            # Insert new candidate
            candidates_col.insert_one(mongo_doc)
        
        logger.info(f"[OK] Saved candidate to MongoDB: {candidate_id} for user: {user_id}")

        # Save JSON to dataset/ (optional, for backup)
        file_path = Path(DATASET_DIR) / f"{candidate_id}.json"
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(mongo_doc, f, ensure_ascii=False, indent=2)

        logger.info(f"[OK] Successfully registered candidate: {candidate_id} for user: {user_id}")
        logger.info(f"[OK] Vector IDs stored: {pinecone_result['vector_ids']}")

        return {
            "success": True, 
            "candidate_id": candidate_id,
            "user_id": user_id,
            "vector_ids": pinecone_result["vector_ids"],
            "message": "Candidate registered successfully and added to vector database"
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to register JSON")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 3. Retrieve candidate (UPDATED to include vector IDs)
# ------------------------------------------------------------
@app.get("/api/candidate-get/{candidate_id}", response_model=CandidateResponse)
async def get_candidate(candidate_id: str):
    doc = candidates_col.find_one({"_id": candidate_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    # Convert ObjectId to string for JSON serialization
    doc["_id"] = str(doc["_id"])
    
    return {
        "success": True, 
        "candidate": doc,
        "vector_ids": doc.get("vector_ids", {})
    }


@app.get("/api/candidate/me", response_model=CandidateResponse)
async def get_candidate_for_current_user(request: Request):
    """
    Fetch candidate profile for the currently logged-in user based on JWT user_id.
    Useful when the frontend doesn't yet know the candidate_id.
    """
    try:
        user_id = _extract_user_id_from_request(request)

        doc = candidates_col.find_one({"user_id": user_id})
        if not doc:
            raise HTTPException(status_code=404, detail="Candidate not found")

        doc["_id"] = str(doc["_id"])

        return {
            "success": True,
            "candidate": doc,
            "vector_ids": doc.get("vector_ids", {}),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch candidate for current user")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 4. Update candidate JSON + update Pinecone (UPDATED with user_id support)
# ------------------------------------------------------------
@app.put("/api/candidate-put/{candidate_id}", response_model=CandidateResponse)
async def update_candidate(candidate_id: str, payload: dict, request: Request):
    try:
        # Extract JWT user_id for verification
        user_id = getattr(request.state, 'user_id', None)
        if not user_id:
            token = request.cookies.get("token")
            if token:
                try:
                    decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                    user_id = decoded.get("userId") or decoded.get("id")
                except:
                    pass

        # Check if candidate exists
        existing_doc = candidates_col.find_one({"_id": candidate_id})
        if not existing_doc:
            raise HTTPException(status_code=404, detail="Candidate not found")

        # Verify ownership if user_id is available
        if user_id and existing_doc.get("user_id") != user_id:
            raise HTTPException(status_code=403, detail="Not authorized to update this candidate")

        # Convert payload to dict for Pinecone
        payload_dict = payload
        
        # Update in Pinecone
        pinecone_result = pinecone_vectoriser.update_candidate(payload_dict, candidate_id)
        
        if not pinecone_result["success"]:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to update candidate in Pinecone: {pinecone_result.get('error', 'Unknown error')}"
            )

        # Update MongoDB document
        update_data = {
            **payload_dict,
            "_id": candidate_id,
            "updated_at": datetime.utcnow().isoformat() + "Z",
            "vector_ids": pinecone_result["vector_ids"],
            "pinecone_metadata": pinecone_result["metadata"]
        }
        
        # Preserve user_id if it exists
        if "user_id" in existing_doc:
            update_data["user_id"] = existing_doc["user_id"]
        elif user_id:
            update_data["user_id"] = user_id

        candidates_col.replace_one({"_id": candidate_id}, update_data, upsert=True)

        # Update dataset file (optional backup)
        file_path = Path(DATASET_DIR) / f"{candidate_id}.json"
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(update_data, f, ensure_ascii=False, indent=2)

        logger.info(f"[OK] Successfully updated candidate: {candidate_id}")
        logger.info(f"[OK] Updated vector IDs: {pinecone_result['vector_ids']}")

        return {
            "success": True, 
            "candidate_id": candidate_id,
            "vector_ids": pinecone_result["vector_ids"],
            "message": "Candidate updated successfully in vector database"
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to update candidate")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 5. Delete candidate + remove from Pinecone (UPDATED)
# ------------------------------------------------------------
@app.delete("/candidate/{candidate_id}")
async def delete_candidate(candidate_id: str):
    try:
        # Get candidate first to log vector IDs
        candidate = candidates_col.find_one({"_id": candidate_id})
        if not candidate:
            raise HTTPException(status_code=404, detail="Candidate not found")

        # Delete from MongoDB
        result = candidates_col.delete_one({"_id": candidate_id})
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Candidate not found")

        # Delete from Pinecone using stored vector IDs
        vector_ids = candidate.get("vector_ids", {})
        logger.info(f"Deleting candidate {candidate_id} with vector IDs: {vector_ids}")
        
        success = pinecone_vectoriser.delete_candidate(candidate_id)
        
        if not success:
            logger.warning(f"Failed to delete candidate {candidate_id} from Pinecone")

        # Delete dataset file (optional)
        file_path = Path(DATASET_DIR) / f"{candidate_id}.json"
        if file_path.exists():
            file_path.unlink()

        return {
            "success": True, 
            "message": "Candidate deleted successfully",
            "deleted_vector_ids": vector_ids
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to delete candidate")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 6. Get candidate vector IDs (helper endpoint)
# ------------------------------------------------------------
@app.get("/candidate/{candidate_id}/vectors", response_model=CandidateVectorsResponse)
async def get_candidate_vectors(candidate_id: str):
    """Get the vector IDs for a candidate"""
    doc = candidates_col.find_one({"_id": candidate_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    return {
        "success": True,
        "candidate_id": candidate_id,
        "vector_ids": doc.get("vector_ids", {}),
        "name": doc.get("name", "Unknown")
    }


# ------------------------------------------------------------
# Helper function: Extract candidate summary
# ------------------------------------------------------------
def extract_candidate_summary(doc: Dict[str, Any]) -> Dict[str, Any]:
    """
    Extract candidate summary details from MongoDB document:
    1) Highest qualification (only qualification + category)
    2) Project - description + project_skills
    3) Experience - designation + description + experience_skills
    4) Certifications
    """
    # --- Highest Qualification ---
    education_data = doc.get("education", [])
    highest_qualification = None
    if isinstance(education_data, list) and education_data:
        education_rank = {
            "post graduate": 4, "masters": 4, "master": 4,
            "undergraduate": 3, "bachelor": 3, "be": 3, "b.tech": 3, "b.e.": 3,
            "diploma": 2, "vocational": 2,
            "higher secondary": 1, "hsc": 1, "12th": 1,
            "secondary": 0, "ssc": 0, "10th": 0
        }
        best_edu, best_score = None, -1
        for edu in education_data:
            qual = edu.get("qualification", "").lower()
            for key, score in education_rank.items():
                if key in qual and score > best_score:
                    best_score = score
                    best_edu = edu
        highest_qualification = best_edu or education_data[0]

        # Only keep qualification + category
        highest_qualification = {
            "qualification": highest_qualification.get("qualification", "Unknown"),
            "category": highest_qualification.get("category", "Unknown")
        }
    else:
        highest_qualification = {"qualification": "Not available", "category": "Not available"}

    # --- Projects ---
    projects_data = doc.get("projects", [])
    projects = []
    if isinstance(projects_data, list):
        for proj in projects_data:
            description = proj.get("description", "No description provided.")
            project_skills = (
                proj.get("project_skills") 
                or proj.get("skills") 
                or proj.get("technologies") 
                or []
            )
            if isinstance(project_skills, str):
                project_skills = [s.strip() for s in project_skills.split(",") if s.strip()]
            projects.append({
                "description": description,
                "project_skills": project_skills
            })

    # --- Experience ---
    experience_data = doc.get("experience", [])
    experience = []
    if isinstance(experience_data, list):
        for exp in experience_data:
            designation = exp.get("designation", "Unknown Role")
            description = exp.get("description", "No description provided.")
            experience_skills = (
                exp.get("experiance_skills")
                or exp.get("skills")
                or exp.get("technologies")
                or []
            )
            if isinstance(experience_skills, str):
                experience_skills = [s.strip() for s in experience_skills.split(",") if s.strip()]
            experience.append({
                "designation": designation,
                "description": description,
                "experience_skills": experience_skills
            })

    # --- Certifications ---
    certifications = doc.get("certifications", [])
    if not isinstance(certifications, list):
        certifications = []

    return {
        "highest_qualification": highest_qualification,
        "projects": projects,
        "experience": experience,
        "certifications": certifications
    }

# ------------------------------------------------------------
# 7. Get candidate summary details by ID (Final)
# ------------------------------------------------------------
@app.get("/candidate/{candidate_id}/summary", response_model=CandidateSummaryResponse)
async def get_candidate_summary(candidate_id: str):
    """
    Retrieve candidate summary details:
    1) Highest qualification (only qualification + category)
    2) Project - description + project_skills
    3) Experience - designation + description + experience_skills
    4) Certifications
    """
    doc = candidates_col.find_one({"_id": candidate_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Candidate not found")

    summary = extract_candidate_summary(doc)
    return summary



@app.post("/api/register-project", status_code=201, response_model=ProjectResponse)
async def register_project(payload: ProjectRegisterRequest, request: Request):
    """
    Register a project with project_description and project_skills.
    The interviewer_id is automatically taken from the authenticated user (cookie).
    """
    try:
        # Convert Pydantic model to dict
        payload_dict = payload.model_dump(exclude_none=True)
        
        # Validate required fields
        project_description = payload_dict.get("project_description", "")
        project_skills = payload_dict.get("project_skills", [])
        application_deadline = payload_dict.get("application_deadline")
        
        if not project_description:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="project_description is required"
            )
        
        if not project_skills:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="project_skills is required (list or string)"
            )
        
        # Get interviewer_id from the authenticated user (from cookie)
        # This depends on how your authentication middleware works
        # If you're using some auth middleware that sets req.user:
        interviewer_id = getattr(request.state, 'user_id', None) or getattr(request, 'user_id', None)
        
        # If you're using a different approach, you might need to decode the JWT from the cookie
        if not interviewer_id:
            # Try to get the token from cookies and decode it
            token = request.cookies.get("token")
            if token:
                try:
                    # Decode the JWT token to get user ID
                    decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                    interviewer_id = decoded.get("userId") or decoded.get("id")
                except jwt.ExpiredSignatureError:
                    raise HTTPException(status_code=401, detail="Token expired")
                except jwt.InvalidTokenError:
                    raise HTTPException(status_code=401, detail="Invalid token")
        
        if not interviewer_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required. Please log in."
            )
        
        # Handle project_skills if it's a string (convert to list)
        if isinstance(project_skills, str):
            # Split by comma and clean up
            project_skills = [skill.strip() for skill in project_skills.split(',') if skill.strip()]
            payload_dict["project_skills"] = project_skills
        
        # Validate application_deadline if provided
        if application_deadline:
            try:
                # Parse to ensure it's a valid ISO format datetime
                deadline_str = str(application_deadline).strip()
                # Normalize: replace Z with +00:00 for parsing
                if deadline_str.endswith('Z'):
                    deadline_str = deadline_str.replace('Z', '+00:00')
                deadline_dt = datetime.fromisoformat(deadline_str)
                
                # Ensure timezone-aware (assume UTC if naive)
                if deadline_dt.tzinfo is None:
                    deadline_dt = deadline_dt.replace(tzinfo=timezone.utc)
                else:
                    # Convert to UTC if not already
                    deadline_dt = deadline_dt.astimezone(timezone.utc)
                
                # Store as ISO format string in UTC with Z suffix
                payload_dict["application_deadline"] = deadline_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            except (ValueError, AttributeError) as e:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"application_deadline must be in ISO format (e.g., '2024-12-31T23:59:59Z'). Error: {str(e)}"
                )
        
        # Generate project ID
        project_id = str(uuid4())
        payload_copy = dict(payload_dict)
        
        # Use project_heading as job_title if job_title not provided
        if not payload_copy.get("job_title") and payload_copy.get("project_heading"):
            payload_copy["job_title"] = payload_copy["project_heading"]
        
        # Add to Pinecone FIRST to get vector IDs
        pinecone_result = pinecone_vectoriser.add_project(payload_copy, project_id)
        
        if not pinecone_result["success"]:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to add project to Pinecone: {pinecone_result.get('error', 'Unknown error')}"
            )
        
        # Now store in MongoDB WITH vector IDs and interviewer_id
        payload_copy["_id"] = project_id
        payload_copy["created_at"] = datetime.utcnow().isoformat() + "Z"
        payload_copy["vector_ids"] = pinecone_result["vector_ids"]  # Store vector IDs
        payload_copy["pinecone_metadata"] = pinecone_result["metadata"]  # Store Pinecone metadata
        payload_copy["interviewer_id"] = interviewer_id  # Store interviewer ID from cookie
        
        # Insert in MongoDB
        projects_col.insert_one(payload_copy)
        logger.info(f"Saved project to MongoDB with id: {project_id} for interviewer: {interviewer_id}")
        
        logger.info(f"Successfully registered project: {project_id} for interviewer: {interviewer_id}")
        logger.info(f"Vector IDs stored: {pinecone_result['vector_ids']}")
        
        return {
            "success": True,
            "project_id": project_id,
            "vector_ids": pinecone_result["vector_ids"],
            "message": "Project registered successfully and added to vector database"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to register project")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/candidate/relevant-projects")
async def get_relevant_projects_for_current_candidate(
    request: Request,
    top_k: int = 100
):
    """
    Get relevant projects for the currently logged-in candidate based on their profile.
    candidate_id is automatically extracted from cookie/JWT token.
    """
    try:
        # Try to extract user_id from request state (set by middleware)
        user_id = getattr(request.state, 'user_id', None)
        # print(f"🔍 Initial user_id from request.state: {user_id}")

        # If not found in request state, try to extract from JWT token in cookie
        if not user_id:
            token = request.cookies.get("token")
            # print(f"🔍 Token found in cookies: {bool(token)}")
            
            if token:
                try:
                    decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                    # print(f"🔍 Decoded JWT payload: {decoded}")
                    
                    # Extract user_id from JWT
                    user_id = (
                        decoded.get("userId") or 
                        decoded.get("user_id") or 
                        decoded.get("id") or
                        decoded.get("userID")
                    )
                    # print(f"🔍 Extracted user_id from JWT: {user_id}")
                    
                except jwt.ExpiredSignatureError:
                    raise HTTPException(status_code=401, detail="Token expired")
                except jwt.InvalidTokenError as e:
                    print(f"[ERROR] JWT decode error: {str(e)}")
                    raise HTTPException(status_code=401, detail="Invalid token")

        if not user_id:
            print("[ERROR] No user_id found in request or token")
            raise HTTPException(status_code=401, detail="Authentication required")

        print(f"[INFO] Final user_id being used: {user_id}")

        # ✅ FIXED: Search candidate by user_id field (which matches JWT user_id)
        candidate_doc = candidates_col.find_one({"user_id": user_id})
        
        if not candidate_doc:
            print(f"[ERROR] Candidate not found in MongoDB for user_id: {user_id}")
            
            # Check if any candidates exist at all
            total_candidates = candidates_col.count_documents({})
            print(f"[INFO] Total candidates in database: {total_candidates}")
            
            if total_candidates == 0:
                raise HTTPException(
                    status_code=404, 
                    detail="No candidate profiles found in database. Please complete your profile first."
                )
            else:
                # List available candidates for debugging
                available_candidates = list(candidates_col.find({}, {'_id': 1, 'user_id': 1, 'name': 1}))
                available_info = []
                for doc in available_candidates:
                    info = {
                        "_id": str(doc['_id']),
                        "user_id": str(doc.get('user_id', 'No user_id')),
                        "name": doc.get('name', 'Unknown')
                    }
                    available_info.append(info)
                
                print(f"[INFO] Available candidates: {available_info}")
                
                raise HTTPException(
                    status_code=404, 
                    detail="Candidate profile not found. Please complete your profile setup first."
                )
        
        # print(f"[OK] Candidate found: {candidate_doc.get('name', 'Unknown')} (MongoDB ID: {candidate_doc['_id']}, JWT user_id: {candidate_doc.get('user_id')})")
        
        # Get candidate's vector IDs
        vector_ids = candidate_doc.get("vector_ids", {})
        if not vector_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Candidate vector IDs not found. Candidate profile may not be properly processed."
            )
        
        # Initialize retrieval pipeline
        retrieval_pipeline = ProjectRetrievalPipeline()
        
        # Get relevant projects
        results = retrieval_pipeline.get_relevant_projects_for_candidate(
            candidate_vector_ids=vector_ids,
            top_k=top_k
        )
        
        # Extract project IDs from combined ranked results
        project_results = [
            {
                "project_id": result["project_id"],
                "overall_score": result["overall_score"],
                "description_score": result["description_score"],
                "skills_score": result["skills_score"]
            }
            for result in results["combined_ranked"]
        ]
        
        # Filter out projects with past deadlines and fetch full project details
        current_time = datetime.now(timezone.utc)
        valid_projects = []
        
        for project_result in project_results:
            project_id = project_result["project_id"]
            
            # Fetch project document from MongoDB
            project_doc = projects_col.find_one({"_id": project_id})
            
            if not project_doc:
                continue
            
            # Check application_deadline
            application_deadline = project_doc.get("application_deadline")
            
            if application_deadline:
                try:
                    deadline_str = str(application_deadline).strip()
                    
                    if deadline_str.endswith('Z'):
                        if re.search(r'[+-]\d{2}:\d{2}Z?$', deadline_str):
                            deadline_str = deadline_str.rstrip('Z')
                        else:
                            deadline_str = deadline_str.replace('Z', '+00:00')
                    
                    deadline_dt = datetime.fromisoformat(deadline_str)
                    
                    if deadline_dt.tzinfo is None:
                        deadline_dt = deadline_dt.replace(tzinfo=timezone.utc)
                    
                    if deadline_dt > current_time:
                        # Add full project details to the result
                        project_result["project_details"] = {
                            "job_title": project_doc.get("job_title"),
                            "project_description": project_doc.get("project_description"),
                            "project_skills": project_doc.get("project_skills", []),
                            "employment_type": project_doc.get("employment_type"),
                            "job_location": project_doc.get("job_location"),
                            "salary_min": project_doc.get("salary_min"),
                            "salary_max": project_doc.get("salary_max"),
                            "salary_frequency": project_doc.get("salary_frequency"),
                            "application_deadline": project_doc.get("application_deadline"),
                            "created_at": project_doc.get("created_at"),
                            "interviewer_id": project_doc.get("interviewer_id")
                        }
                        valid_projects.append(project_result)
                    else:
                        logger.info(f"Skipping project {project_id} - deadline {application_deadline} is in the past")
                except (ValueError, AttributeError) as e:
                    logger.error(f"Invalid deadline format for project {project_id}: {application_deadline}. Error: {str(e)}")
            else:
                # No deadline specified, include the project with details
                project_result["project_details"] = {
                    "job_title": project_doc.get("job_title"),
                    "project_description": project_doc.get("project_description"),
                    "project_skills": project_doc.get("project_skills", []),
                    "employment_type": project_doc.get("employment_type"),
                    "job_location": project_doc.get("job_location"),
                    "salary_min": project_doc.get("salary_min"),
                    "salary_max": project_doc.get("salary_max"),
                    "salary_frequency": project_doc.get("salary_frequency"),
                    "application_deadline": project_doc.get("application_deadline"),
                    "created_at": project_doc.get("created_at"),
                    "interviewer_id": project_doc.get("interviewer_id")
                }
                valid_projects.append(project_result)
        
        return {
            "success": True,
            "candidate_id": str(candidate_doc["_id"]),
            "user_id": str(candidate_doc.get("user_id")),
            "candidate_name": candidate_doc.get("name", "Unknown"),
            "total_projects_matched": len(project_results),
            "total_valid_projects": len(valid_projects),
            "projects": valid_projects
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch candidate relevant projects")
        raise HTTPException(status_code=500, detail=str(e))  


# ------------------------------------------------------------
# 12. Job Applications - Candidate & Interviewer views
# ------------------------------------------------------------

def _extract_user_id_from_request(request: Request) -> str:
    """
    Helper to consistently extract JWT user_id from FastAPI request/cookies.
    Returns user_id string or raises HTTPException if not authenticated.
    """
    user_id = getattr(request.state, "user_id", None)

    if not user_id:
        token = request.cookies.get("token")
        if token:
            try:
                decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                user_id = (
                    decoded.get("userId")
                    or decoded.get("user_id")
                    or decoded.get("id")
                    or decoded.get("userID")
                )
            except jwt.ExpiredSignatureError:
                raise HTTPException(status_code=401, detail="Token expired")
            except jwt.InvalidTokenError:
                raise HTTPException(status_code=401, detail="Invalid token")

    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    return user_id


@app.post("/api/applications/apply")
async def apply_to_project(request: Request, payload: dict = Body(...)):
    """
    Candidate applies to a project.
    Expects JSON with at minimum:
      - project_id: str
      - project_details: optional snapshot of job details for faster UI
    """
    try:
        project_id = payload.get("project_id")
        project_details = payload.get("project_details") or {}

        if not project_id:
            raise HTTPException(status_code=400, detail="project_id is required")

        user_id = _extract_user_id_from_request(request)

        # Candidate profile must exist and be linked via user_id
        candidate_doc = candidates_col.find_one({"user_id": user_id})
        if not candidate_doc:
            raise HTTPException(
                status_code=400,
                detail="Candidate profile not found. Please complete your profile first.",
            )

        # Avoid duplicate applications
        existing = applications_col.find_one(
            {"user_id": user_id, "project_id": project_id}
        )
        if existing:
            return {
                "success": True,
                "application_id": str(existing["_id"]),
                "status": existing.get("status", "applied"),
                "message": "You have already applied to this job.",
            }

        now = datetime.utcnow().isoformat() + "Z"

        # Minimal snapshot of job info so candidate dashboard can render quickly
        snapshot = {
            "job_title": project_details.get("job_title"),
            "employment_type": project_details.get("employment_type"),
            "job_location": project_details.get("job_location"),
            "salary_min": project_details.get("salary_min"),
            "salary_max": project_details.get("salary_max"),
            "salary_frequency": project_details.get("salary_frequency"),
        }

        app_doc = {
            "_id": str(uuid4()),
            "user_id": user_id,
            "candidate_id": str(candidate_doc["_id"]),
            "project_id": project_id,
            "status": "applied",
            "project_snapshot": snapshot,
            "created_at": now,
            "updated_at": now,
        }

        applications_col.insert_one(app_doc)
        logger.info(
            f"Created application {app_doc['_id']} for user_id {user_id} project {project_id}"
        )

        return {
            "success": True,
            "application_id": app_doc["_id"],
            "status": app_doc["status"],
            "message": "Application submitted successfully.",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to create application")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/applications/mine")
async def get_my_applications(request: Request):
    """
    Candidate: list all applications for the logged-in user.
    """
    try:
        user_id = _extract_user_id_from_request(request)

        cursor = applications_col.find({"user_id": user_id}).sort("created_at", -1)
        applications = []
        for doc in cursor:
            applications.append(
                {
                    "application_id": str(doc.get("_id")),
                    "project_id": doc.get("project_id"),
                    "status": doc.get("status", "applied"),
                    "created_at": doc.get("created_at"),
                    "updated_at": doc.get("updated_at"),
                    "project_snapshot": doc.get("project_snapshot", {}),
                }
            )

        return {"success": True, "applications": applications}

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch applications for candidate")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/applications/by-project/{project_id}")
async def get_applications_for_project(project_id: str, request: Request):
    """
    Interviewer: list all applicants for a specific project they own.
    """
    try:
        user_id = _extract_user_id_from_request(request)

        project_doc = projects_col.find_one({"_id": project_id})
        if not project_doc:
            raise HTTPException(status_code=404, detail="Project not found")

        if str(project_doc.get("interviewer_id")) != str(user_id):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to view applicants for this project",
            )

        cursor = applications_col.find({"project_id": project_id}).sort(
            "created_at", -1
        )
        applicants = []

        for doc in cursor:
            candidate_id = doc.get("candidate_id")
            candidate_doc = None
            if candidate_id:
                candidate_doc = candidates_col.find_one({"_id": candidate_id})

            applicants.append(
                {
                    "application_id": str(doc.get("_id")),
                    "status": doc.get("status", "applied"),
                    "created_at": doc.get("created_at"),
                    "updated_at": doc.get("updated_at"),
                    "candidate": {
                        "candidate_id": candidate_id,
                        "name": candidate_doc.get("name")
                        if candidate_doc
                        else "Unknown",
                        "total_experience_years": candidate_doc.get(
                            "total_experience_years"
                        )
                        if candidate_doc
                        else None,
                        "current_role": candidate_doc.get("experience", [{}])[0].get(
                            "designation"
                        )
                        if candidate_doc and candidate_doc.get("experience")
                        else None,
                    },
                }
            )

        return {
            "success": True,
            "project_id": project_id,
            "applicants": applicants,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch applicants for project")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/applications/counts-for-my-projects")
async def get_application_counts_for_my_projects(request: Request):
    """
    Interviewer: get application counts for all of their projects.
    Returns a mapping of { project_id: count }.
    """
    try:
        user_id = _extract_user_id_from_request(request)

        # Find all projects owned by this interviewer
        projects = list(projects_col.find({"interviewer_id": user_id}, {"_id": 1}))
        project_ids = [str(p["_id"]) for p in projects]

        counts = {}
        for pid in project_ids:
            counts[pid] = applications_col.count_documents({"project_id": pid})

        return {"success": True, "counts": counts}

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch application counts for interviewer")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/invite-candidate")
async def invite_candidate(payload: Dict[str, Any] = Body(...)):
    """
    Send an interview invitation email to a candidate for a given project.
    Expects JSON with:
      - project_id: str
      - candidate_id: str
    """
    try:
        project_id = payload.get("project_id")
        candidate_id = payload.get("candidate_id")

        if not project_id or not candidate_id:
            raise HTTPException(status_code=400, detail="project_id and candidate_id are required")

        project_doc = projects_col.find_one({"_id": project_id})
        if not project_doc:
            raise HTTPException(status_code=404, detail="Project not found")

        candidate_doc = candidates_col.find_one({"_id": candidate_id})
        if not candidate_doc:
            raise HTTPException(status_code=404, detail="Candidate not found")

        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            raise HTTPException(status_code=400, detail="Candidate email not available")

        project_title = project_doc.get("job_title") or project_doc.get("project_heading") or "Job Opportunity"
        candidate_name = candidate_doc.get("name", "Candidate")

        # Email configuration from environment
        smtp_host = os.getenv("SMTP_HOST")
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER")
        smtp_password = os.getenv("SMTP_PASSWORD")
        sender_email = os.getenv("SENDER_EMAIL", smtp_user)

        if not (smtp_host and smtp_user and smtp_password and sender_email):
            raise HTTPException(
                status_code=500,
                detail="Email configuration is missing. Please set SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and SENDER_EMAIL.",
            )

        subject = f"Interview Opportunity: {project_title}"
        html_body = f"""
        <h3>Hi {candidate_name},</h3>
        <p>You have been invited to apply for the role of <strong>{project_title}</strong>.</p>
        <p>Please log in to the HireAI portal to review the job details and continue the interview process.</p>
        <p>Best regards,<br/>HireAI Team</p>
        """

        message = emails.html(
            subject=subject,
            html=html_body,
            mail_from=sender_email,
        )

        response = message.send(
            to=recipient_email,
            smtp={
                "host": smtp_host,
                "port": smtp_port,
                "user": smtp_user,
                "password": smtp_password,
                "tls": True,
            },
        )

        if response.status_code not in (250, 251):
            logger.error("Failed to send invite email. SMTP response: %s", response)
            raise HTTPException(status_code=500, detail="Failed to send invitation email")

        return {
            "success": True,
            "message": f"Invitation email sent to {recipient_email}",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to send invitation email")
        raise HTTPException(status_code=500, detail=str(e))


@app.patch("/api/applications/{application_id}/status")
async def update_application_status(
    application_id: str, request: Request, payload: dict = Body(...)
):
    """
    Interviewer: update status of an application.
    Allowed statuses: applied, shortlisted, rejected, hired.
    """
    try:
        user_id = _extract_user_id_from_request(request)
        new_status = (payload.get("status") or "").lower()

        allowed_statuses = {"applied", "shortlisted", "rejected", "hired"}
        if new_status not in allowed_statuses:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status. Allowed: {', '.join(sorted(allowed_statuses))}",
            )

        app_doc = applications_col.find_one({"_id": application_id})
        if not app_doc:
            raise HTTPException(status_code=404, detail="Application not found")

        project_id = app_doc.get("project_id")
        project_doc = projects_col.find_one({"_id": project_id})
        if not project_doc:
            raise HTTPException(status_code=404, detail="Project not found")

        if str(project_doc.get("interviewer_id")) != str(user_id):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to update this application",
            )

        now = datetime.utcnow().isoformat() + "Z"
        applications_col.update_one(
            {"_id": application_id},
            {"$set": {"status": new_status, "updated_at": now}},
        )

        return {
            "success": True,
            "application_id": application_id,
            "status": new_status,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to update application status")
        raise HTTPException(status_code=500, detail=str(e))

# 12. Get Project by ID (NEW)
# ------------------------------------------------------------
@app.get("/api/project/{project_id}", response_model=ProjectResponse)
async def get_project(project_id: str):
    """
    Retrieve project information by project ID.
    """
    doc = projects_col.find_one({"_id": project_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Convert ObjectId to string for JSON serialization if present
    if "_id" in doc:
        doc["_id"] = str(doc["_id"])
    
    return {
        "success": True, 
        "project": doc,
        "vector_ids": doc.get("vector_ids", {})
    }


# ------------------------------------------------------------
# 13. Update Project (NEW)
# ------------------------------------------------------------
@app.put("/project/{project_id}", response_model=ProjectResponse)
async def update_project(project_id: str, payload: ProjectUpdateRequest):
    """
    Update project JSON and update Pinecone.
    All fields are optional - only provided fields will be updated.
    """
    try:
        # Check if project exists
        existing_doc = projects_col.find_one({"_id": project_id})
        if not existing_doc:
            raise HTTPException(status_code=404, detail="Project not found")

        # Convert Pydantic model to dict, excluding None values
        payload_dict = payload.model_dump(exclude_none=True)
        
        # Merge with existing document - use provided values or keep existing ones
        project_description = payload_dict.get("project_description", existing_doc.get("project_description", ""))
        project_skills = payload_dict.get("project_skills", existing_doc.get("project_skills", []))
        
        if not project_description:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="project_description is required"
            )
        
        if not project_skills:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="project_skills is required (list or string)"
            )

        # Validate application_deadline if provided
        application_deadline = payload_dict.get("application_deadline")
        if application_deadline:
            try:
                # Parse to ensure it's a valid ISO format datetime
                deadline_str = str(application_deadline).strip()
                # Normalize: replace Z with +00:00 for parsing
                if deadline_str.endswith('Z'):
                    deadline_str = deadline_str.replace('Z', '+00:00')
                deadline_dt = datetime.fromisoformat(deadline_str)
                
                # Ensure timezone-aware (assume UTC if naive)
                if deadline_dt.tzinfo is None:
                    deadline_dt = deadline_dt.replace(tzinfo=timezone.utc)
                else:
                    # Convert to UTC if not already
                    deadline_dt = deadline_dt.astimezone(timezone.utc)
                
                # Store as ISO format string in UTC with Z suffix
                payload_dict["application_deadline"] = deadline_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            except (ValueError, AttributeError) as e:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"application_deadline must be in ISO format (e.g., '2024-12-31T23:59:59Z'). Error: {str(e)}"
                )

        # Merge payload_dict with existing document for complete update
        # Only update fields that were provided, keep others from existing_doc
        update_data = {**existing_doc, **payload_dict}
        # Ensure required fields are present
        update_data["project_description"] = project_description
        update_data["project_skills"] = project_skills

        # Update in Pinecone (only send project_description and project_skills)
        pinecone_payload = {
            "project_description": project_description,
            "project_skills": project_skills
        }
        pinecone_result = pinecone_vectoriser.update_project(pinecone_payload, project_id)
        
        if not pinecone_result["success"]:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to update project in Pinecone: {pinecone_result.get('error', 'Unknown error')}"
            )

        # Update MongoDB document
        payload_copy = dict(update_data)
        payload_copy["_id"] = project_id
        payload_copy["updated_at"] = datetime.utcnow().isoformat() + "Z"
        payload_copy["vector_ids"] = pinecone_result["vector_ids"]  # Update vector IDs
        payload_copy["pinecone_metadata"] = pinecone_result["metadata"]  # Update metadata
        # Preserve created_at if it exists
        if "created_at" in existing_doc:
            payload_copy["created_at"] = existing_doc["created_at"]

        projects_col.replace_one({"_id": project_id}, payload_copy, upsert=True)

        logger.info(f"Successfully updated project: {project_id}")
        logger.info(f"Updated vector IDs: {pinecone_result['vector_ids']}")

        return {
            "success": True, 
            "project_id": project_id,
            "vector_ids": pinecone_result["vector_ids"],
            "message": "Project updated successfully in vector database"
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to update project")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 14. Delete Project (NEW)
# ------------------------------------------------------------
@app.delete("/project/{project_id}")
async def delete_project(project_id: str):
    """
    Delete project and remove from Pinecone.
    """
    try:
        # Get project first to log vector IDs
        project = projects_col.find_one({"_id": project_id})
        if not project:
            raise HTTPException(status_code=404, detail="Project not found")

        # Delete from MongoDB
        result = projects_col.delete_one({"_id": project_id})
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Project not found")

        # Delete from Pinecone using stored vector IDs
        vector_ids = project.get("vector_ids", {})
        logger.info(f"Deleting project {project_id} with vector IDs: {vector_ids}")
        
        success = pinecone_vectoriser.delete_project(project_id)
        
        if not success:
            logger.warning(f"Failed to delete project {project_id} from Pinecone")

        return {
            "success": True, 
            "message": "Project deleted successfully",
            "deleted_vector_ids": vector_ids
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to delete project")
        raise HTTPException(status_code=500, detail=str(e))

# ------------------------------------------------------------
# 15. Get ranked candidates for project (UPDATED)
# ------------------------------------------------------------

@app.post("/get-ranked-candidates", response_model=GetRankedCandidatesResponse)
@app.post("/api/get-ranked-candidates", response_model=GetRankedCandidatesResponse)
async def get_ranked_candidates(request: GetRankedCandidatesRequest):
    """
    Get ranked candidates based on project ID.
    Fetches project data from MongoDB and uses project_description and project_skills for matching.
    Returns top_k ranked candidates.
    """
    try:
        # Extract fields from request
        project_id = request.project_id
        top_k = request.top_k
        # Convert filters to dict, keeping None values for filters that should be ignored
        filters = request.filters.model_dump() if request.filters else {}
        
        # Fetch project from MongoDB
        project_doc = projects_col.find_one({"_id": project_id})
        if not project_doc:
            raise HTTPException(status_code=404, detail="Project not found")
        
        # Extract project description and skills
        project_description = project_doc.get("project_description", "")
        project_skills_raw = project_doc.get("project_skills", [])
        
        # Handle project_skills - can be list or string
        if isinstance(project_skills_raw, str):
            # Convert comma-separated string to list
            required_skills = [skill.strip() for skill in project_skills_raw.split(",") if skill.strip()]
        elif isinstance(project_skills_raw, list):
            required_skills = [str(skill).strip() for skill in project_skills_raw if skill]
        else:
            required_skills = []
        
        if not project_description:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Project description not found in project data"
            )
        
        if not required_skills:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Project skills not found in project data"
            )
        
        # Initialize the retrieval pipeline
        retrieval_pipeline = CandidateRetrievalPipeline()
        
        # Retrieve ranked candidates (this returns all candidates, not just top-k)
        results = retrieval_pipeline.retrieve_ranked_candidates(
            project_description=project_description,
            required_skills=required_skills,
            filters=filters
        )
        
        # Limit to top_k results
        combined_results = results["combined_ranked"][:top_k]

        # Enrich each candidate with email + has_applied flag
        enriched_results = []
        for candidate in combined_results:
            candidate_id = candidate.get("candidate_id")
            email: Optional[str] = None
            has_applied: bool = False

            if candidate_id:
                # Look up candidate profile for email
                cand_doc = candidates_col.find_one({"_id": candidate_id})
                if cand_doc:
                    email = cand_doc.get("mail")

                # Check if this candidate has already applied to the project
                has_applied = applications_col.count_documents(
                    {"candidate_id": candidate_id, "project_id": project_id}
                ) > 0

            enriched_candidate = dict(candidate)
            enriched_candidate["email"] = email
            enriched_candidate["has_applied"] = has_applied
            enriched_results.append(enriched_candidate)

        # Return only the enriched combined ranked results (top_k)
        return {
            "success": True,
            "project_id": project_id,
            "project_description": project_description,
            "required_skills": required_skills,
            "filters_applied": filters,
            "top_k": top_k,
            "results_count": {
                "professional_summary": len(results["professional_summary_ranked"]),
                "project_portfolio": len(results["project_portfolio_ranked"]),
                "skills_matrix": len(results["skills_matrix_ranked"]),
                "combined_total": len(results["combined_ranked"]),
                "combined_returned": len(enriched_results)
            },
            "combined_ranked_results": enriched_results
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to get ranked candidates")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error retrieving ranked candidates: {str(e)}"
        )


# ------------------------------------------------------------
# 16. Get All Projects under an Interviewer 
# ------------------------------------------------------------

@app.get("/api/get-my-projects")
async def get_my_projects(request: Request):
    """
    Fetch all projects created by the logged-in interviewer.
    interviewer_id is automatically extracted from cookie/JWT token.
    """
    try:
        # Try to extract interviewer_id from request or cookie (same as register-project)
        interviewer_id = getattr(request.state, 'user_id', None) or getattr(request, 'user_id', None)

        # Try to decode from cookie if not found
        if not interviewer_id:
            token = request.cookies.get("token")
            if token:
                try:
                    decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                    interviewer_id = decoded.get("userId") or decoded.get("id")
                except jwt.ExpiredSignatureError:
                    raise HTTPException(status_code=401, detail="Token expired")
                except jwt.InvalidTokenError:
                    raise HTTPException(status_code=401, detail="Invalid token")

        if not interviewer_id:
            raise HTTPException(status_code=401, detail="Authentication required")

        # Fetch all projects from MongoDB for that interviewer
        projects = list(projects_col.find({"interviewer_id": interviewer_id}))

        # Convert ObjectId to string and format response
        for project in projects:
            project["_id"] = str(project["_id"])

        if not projects:
            return {"message": "No projects found for this interviewer", "projects": []}

        return {
            "success": True,
            "count": len(projects),
            "projects": projects
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch interviewer projects")
        raise HTTPException(status_code=500, detail=str(e))


# ------------------------------------------------------------
# Interview Management Endpoints
# ------------------------------------------------------------

@app.get("/api/applications/shortlisted", response_model=ShortlistedListResponse)
async def get_shortlisted_applications(request: Request):
    """
    Get all shortlisted applications for the current interviewer's projects.
    Returns candidate details, job details, and interview status.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        # First, find all projects owned by this interviewer
        projects = list(projects_col.find({"interviewer_id": interviewer_id}, {"_id": 1}))
        project_ids = [str(p["_id"]) for p in projects]
        
        if not project_ids:
            return {
                "success": True,
                "count": 0,
                "candidates": []
            }
        
        # Find all shortlisted applications for these projects
        cursor = applications_col.find({
            "project_id": {"$in": project_ids},
            "status": "shortlisted"
        }).sort("updated_at", -1)
        
        shortlisted_apps = list(cursor)
        
        # Get all scheduled interviews to check which candidates are already scheduled
        scheduled_interviews = list(interviews_col.find({
            "interviewer_id": interviewer_id
        }))
        
        # Create a set of application IDs that have scheduled interviews
        scheduled_app_ids = set()
        interview_by_app = {}
        for interview in scheduled_interviews:
            app_id = interview.get("application_id")
            if app_id:
                scheduled_app_ids.add(app_id)
                interview_by_app[app_id] = interview
        
        # Enrich with candidate and job details
        enriched_results = []
        for app in shortlisted_apps:
            candidate_id = app.get("candidate_id")
            project_id = app.get("project_id")
            
            # Fetch candidate details
            candidate_doc = None
            if candidate_id:
                candidate_doc = candidates_col.find_one({"_id": candidate_id})
            
            # Fetch project/job details
            project_doc = None
            if project_id:
                project_doc = projects_col.find_one({"_id": project_id})
            
            # Get interview details if scheduled
            interview_scheduled = app["_id"] in scheduled_app_ids
            interview_details = None
            if interview_scheduled:
                interview = interview_by_app.get(app["_id"])
                if interview:
                    interview_details = {
                        "interview_id": str(interview.get("_id")),
                        "scheduled_time": interview.get("scheduled_time"),
                        "duration": interview.get("duration"),
                        "interview_type": interview.get("interview_type"),
                        "meeting_link": interview.get("meeting_link"),
                        "status": interview.get("status")
                    }
            
            # Get candidate's current role from experience
            current_role = None
            if candidate_doc and candidate_doc.get("experience"):
                exp_list = candidate_doc.get("experience", [])
                if exp_list and isinstance(exp_list, list) and len(exp_list) > 0:
                    current_role = exp_list[0].get("designation")
            
            enriched_results.append({
                "application_id": str(app["_id"]),
                "candidate_id": candidate_id,
                "candidate_name": candidate_doc.get("name", "Unknown") if candidate_doc else "Unknown",
                "candidate_email": candidate_doc.get("mail") if candidate_doc else None,
                "candidate_current_role": current_role,
                "candidate_experience_years": candidate_doc.get("total_experience_years") if candidate_doc else None,
                "job_title": project_doc.get("job_title") or project_doc.get("project_heading", "Unknown Position") if project_doc else "Unknown Position",
                "project_id": project_id,
                "status": app.get("status", "shortlisted"),
                "shortlisted_at": app.get("updated_at") or app.get("created_at"),
                "interview_scheduled": interview_scheduled,
                "interview_details": interview_details
            })
        
        return {
            "success": True,
            "count": len(enriched_results),
            "candidates": enriched_results
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch shortlisted applications")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/interviews/scheduled", response_model=InterviewListResponse)
async def get_scheduled_interviews(request: Request):
    """
    Get all scheduled interviews for the current interviewer.
    Returns interview details including candidate and job information.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        # Find all scheduled interviews for this interviewer
        cursor = interviews_col.find({
            "interviewer_id": interviewer_id,
            "status": {"$in": ["scheduled", "rescheduled"]}
        }).sort("scheduled_time", 1)  # Sort by soonest first
        
        scheduled_interviews = list(cursor)
        
        # Enrich with candidate and job details
        enriched_results = []
        for interview in scheduled_interviews:
            candidate_id = interview.get("candidate_id")
            application_id = interview.get("application_id")
            project_id = interview.get("project_id")
            
            # Fetch candidate details
            candidate_doc = None
            if candidate_id:
                candidate_doc = candidates_col.find_one({"_id": candidate_id})
            
            # Fetch project/job details
            project_doc = None
            if project_id:
                project_doc = projects_col.find_one({"_id": project_id})
            
            # Fetch application details to get status
            application_doc = None
            if application_id:
                application_doc = applications_col.find_one({"_id": application_id})
            
            # Get candidate's current role
            current_role = None
            if candidate_doc and candidate_doc.get("experience"):
                exp_list = candidate_doc.get("experience", [])
                if exp_list and isinstance(exp_list, list) and len(exp_list) > 0:
                    current_role = exp_list[0].get("designation")
            
            enriched_results.append({
                "interview_id": str(interview["_id"]),
                "application_id": application_id,
                "candidate_id": candidate_id,
                "candidate_name": interview.get("candidate_name") or (candidate_doc.get("name") if candidate_doc else "Unknown"),
                "candidate_email": candidate_doc.get("mail") if candidate_doc else None,
                "candidate_current_role": current_role,
                "candidate_experience_years": candidate_doc.get("total_experience_years") if candidate_doc else None,
                "job_title": interview.get("job_title") or (project_doc.get("job_title") if project_doc else "Unknown Position"),
                "project_id": project_id,
                "interviewer_id": interviewer_id,
                "scheduled_time": interview.get("scheduled_time"),
                "duration": interview.get("duration", 60),
                "interview_type": interview.get("interview_type", "video"),
                "meeting_link": interview.get("meeting_link"),
                "notes": interview.get("notes"),
                "status": interview.get("status", "scheduled"),
                "application_status": application_doc.get("status") if application_doc else None,
                "created_at": interview.get("created_at"),
                "updated_at": interview.get("updated_at")
            })
        
        return {
            "success": True,
            "count": len(enriched_results),
            "interviews": enriched_results
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch scheduled interviews")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/interviews/schedule", response_model=InterviewActionResponse)
async def schedule_interview(
    request: Request,
    interview_data: InterviewScheduleRequest
):
    """
    Schedule a new interview for a shortlisted candidate.
    Creates interview record and sends email notification to candidate with meeting link.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        application_id = interview_data.application_id
        candidate_id = interview_data.candidate_id
        scheduled_time = interview_data.scheduled_time
        
        # Verify the application exists and is shortlisted
        application_doc = applications_col.find_one({"_id": application_id})
        if not application_doc:
            raise HTTPException(status_code=404, detail="Application not found")
        
        if application_doc.get("status") != "shortlisted":
            raise HTTPException(
                status_code=400,
                detail="Can only schedule interviews for shortlisted candidates"
            )
        
        # Verify the candidate exists
        candidate_doc = candidates_col.find_one({"_id": candidate_id})
        if not candidate_doc:
            raise HTTPException(status_code=404, detail="Candidate not found")
        
        # Get project details
        project_id = application_doc.get("project_id")
        project_doc = None
        if project_id:
            project_doc = projects_col.find_one({"_id": project_id})
        
        # Check if interview already exists for this application
        existing_interview = interviews_col.find_one({
            "application_id": application_id,
            "status": {"$in": ["scheduled", "rescheduled"]}
        })
        
        if existing_interview:
            # Instead of creating new, update existing
            return await _reschedule_existing_interview(
                str(existing_interview["_id"]),
                interview_data.dict(),
                interviewer_id
            )
        
        # Create new interview record
        now = datetime.utcnow().isoformat() + "Z"
        interview_id = str(uuid4())
        
        # Generate meeting links (store for reference, though they'll be generated dynamically)
        meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5174")
        candidate_name = interview_data.candidate_name or candidate_doc.get("name", "Unknown")
        
        # Prepare interview document
        interview_doc = {
            "_id": interview_id,
            "application_id": application_id,
            "candidate_id": candidate_id,
            "candidate_name": candidate_name,
            "candidate_email": candidate_doc.get("mail"),
            "job_title": interview_data.job_title or (project_doc.get("job_title") if project_doc else "Position"),
            "project_id": project_id,
            "interviewer_id": interviewer_id,
            "scheduled_time": scheduled_time,
            "duration": interview_data.duration,
            "interview_type": interview_data.interview_type,
            "meeting_link": interview_data.meeting_link,
            "notes": interview_data.notes,
            "status": "scheduled",
            "created_at": now,
            "updated_at": now,
            "meeting_room_id": interview_id,  # Store the interview ID as the meeting room ID
            "meeting_url": f"{meet_janus_url}/?room={interview_id}"  # Base meeting URL
        }
        
        # Insert into database
        interviews_col.insert_one(interview_doc)
        logger.info(f"Created interview {interview_id} for application {application_id}")
        
        # Send email notification to candidate with meeting link
        email_sent = await _send_interview_invitation_email(
            candidate_doc=candidate_doc,
            interview_data=interview_doc,
            project_doc=project_doc
        )
        
        if not email_sent:
            logger.warning(f"Failed to send interview invitation email for interview {interview_id}")
        else:
            # Update the interview record to mark email as sent
            interviews_col.update_one(
                {"_id": interview_id},
                {"$set": {"email_sent": True, "email_sent_at": now}}
            )
        
        return {
            "success": True,
            "interview_id": interview_id,
            "message": "Interview scheduled successfully",
            "email_sent": email_sent,
            "meeting_room_id": interview_id  # Return the meeting room ID to frontend
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to schedule interview")
        raise HTTPException(status_code=500, detail=str(e))

# @app.post("/api/interviews/schedule", response_model=InterviewActionResponse)
# async def schedule_interview(
#     request: Request,
#     interview_data: InterviewScheduleRequest
# ):
#     """
#     Schedule a new interview for a shortlisted candidate.
#     Creates interview record and sends email notification to candidate.
#     """
#     try:
#         # Extract interviewer ID from JWT token
#         interviewer_id = _extract_user_id_from_request(request)
        
#         application_id = interview_data.application_id
#         candidate_id = interview_data.candidate_id
#         scheduled_time = interview_data.scheduled_time
        
#         # Verify the application exists and is shortlisted
#         application_doc = applications_col.find_one({"_id": application_id})
#         if not application_doc:
#             raise HTTPException(status_code=404, detail="Application not found")
        
#         if application_doc.get("status") != "shortlisted":
#             raise HTTPException(
#                 status_code=400,
#                 detail="Can only schedule interviews for shortlisted candidates"
#             )
        
#         # Verify the candidate exists
#         candidate_doc = candidates_col.find_one({"_id": candidate_id})
#         if not candidate_doc:
#             raise HTTPException(status_code=404, detail="Candidate not found")
        
#         # Get project details
#         project_id = application_doc.get("project_id")
#         project_doc = None
#         if project_id:
#             project_doc = projects_col.find_one({"_id": project_id})
        
#         # Check if interview already exists for this application
#         existing_interview = interviews_col.find_one({
#             "application_id": application_id,
#             "status": {"$in": ["scheduled", "rescheduled"]}
#         })
        
#         if existing_interview:
#             # Instead of creating new, update existing
#             return await _reschedule_existing_interview(
#                 str(existing_interview["_id"]),
#                 interview_data.dict(),
#                 interviewer_id
#             )
        
#         # Create new interview record
#         now = datetime.utcnow().isoformat() + "Z"
#         interview_id = str(uuid4())
        
#         # Prepare interview document
#         interview_doc = {
#             "_id": interview_id,
#             "application_id": application_id,
#             "candidate_id": candidate_id,
#             "candidate_name": interview_data.candidate_name or candidate_doc.get("name", "Unknown"),
#             "job_title": interview_data.job_title or (project_doc.get("job_title") if project_doc else "Position"),
#             "project_id": project_id,
#             "interviewer_id": interviewer_id,
#             "scheduled_time": scheduled_time,
#             "duration": interview_data.duration,
#             "interview_type": interview_data.interview_type,
#             "meeting_link": interview_data.meeting_link,
#             "notes": interview_data.notes,
#             "status": "scheduled",
#             "created_at": now,
#             "updated_at": now
#         }
        
#         # Insert into database
#         interviews_col.insert_one(interview_doc)
#         logger.info(f"Created interview {interview_id} for application {application_id}")
        
#         # Send email notification to candidate
#         email_sent = await _send_interview_invitation_email(
#             candidate_doc=candidate_doc,
#             interview_data=interview_doc,
#             project_doc=project_doc
#         )
        
#         if not email_sent:
#             logger.warning(f"Failed to send interview invitation email for interview {interview_id}")
        
#         return {
#             "success": True,
#             "interview_id": interview_id,
#             "message": "Interview scheduled successfully",
#             "email_sent": email_sent
#         }
        
#     except HTTPException:
#         raise
#     except Exception as e:
#         logger.exception("Failed to schedule interview")
#         raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/interviews/{interview_id}/reschedule", response_model=InterviewActionResponse)
async def reschedule_interview(
    interview_id: str,
    request: Request,
    reschedule_data: InterviewRescheduleRequest
):
    """
    Reschedule an existing interview.
    Updates the interview record and sends email notification to candidate.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        # Find the interview
        interview_doc = interviews_col.find_one({"_id": interview_id})
        if not interview_doc:
            raise HTTPException(status_code=404, detail="Interview not found")
        
        # Verify ownership
        if str(interview_doc.get("interviewer_id")) != str(interviewer_id):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to reschedule this interview"
            )
        
        # Update interview
        now = datetime.utcnow().isoformat() + "Z"
        update_data = {
            "scheduled_time": reschedule_data.scheduled_time,
            "status": "rescheduled",
            "updated_at": now
        }
        
        # Optional fields
        if reschedule_data.duration is not None:
            update_data["duration"] = reschedule_data.duration
        if reschedule_data.meeting_link is not None:
            update_data["meeting_link"] = reschedule_data.meeting_link
        if reschedule_data.notes is not None:
            update_data["notes"] = reschedule_data.notes
        if reschedule_data.reason is not None:
            update_data["reschedule_reason"] = reschedule_data.reason
        
        interviews_col.update_one(
            {"_id": interview_id},
            {"$set": update_data}
        )
        
        # Get candidate for email
        candidate_id = interview_doc.get("candidate_id")
        candidate_doc = None
        if candidate_id:
            candidate_doc = candidates_col.find_one({"_id": candidate_id})
        
        # Send reschedule email
        email_sent = False
        if candidate_doc:
            email_sent = await _send_interview_reschedule_email(
                candidate_doc=candidate_doc,
                interview_data={**interview_doc, **update_data}
            )
        
        return {
            "success": True,
            "interview_id": interview_id,
            "message": "Interview rescheduled successfully",
            "email_sent": email_sent
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to reschedule interview")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/interviews/{interview_id}/cancel", response_model=InterviewActionResponse)
async def cancel_interview(
    interview_id: str,
    request: Request,
    reason: Optional[str] = Body(None, embed=True)
):
    """
    Cancel a scheduled interview.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        # Find the interview
        interview_doc = interviews_col.find_one({"_id": interview_id})
        if not interview_doc:
            raise HTTPException(status_code=404, detail="Interview not found")
        
        # Verify ownership
        if str(interview_doc.get("interviewer_id")) != str(interviewer_id):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to cancel this interview"
            )
        
        # Update interview status
        now = datetime.utcnow().isoformat() + "Z"
        update_data = {
            "status": "cancelled",
            "cancelled_at": now,
            "updated_at": now
        }
        if reason:
            update_data["cancellation_reason"] = reason
        
        interviews_col.update_one(
            {"_id": interview_id},
            {"$set": update_data}
        )
        
        # Get candidate for email
        candidate_id = interview_doc.get("candidate_id")
        candidate_doc = None
        if candidate_id:
            candidate_doc = candidates_col.find_one({"_id": candidate_id})
        
        # Send cancellation email
        email_sent = False
        if candidate_doc:
            email_sent = await _send_interview_cancellation_email(
                candidate_doc=candidate_doc,
                interview_data={**interview_doc, **update_data}
            )
        
        return {
            "success": True,
            "interview_id": interview_id,
            "message": "Interview cancelled successfully",
            "email_sent": email_sent
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to cancel interview")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/interviews/{interview_id}", response_model=InterviewResponse)
async def get_interview_details(
    interview_id: str,
    request: Request
):
    """
    Get detailed information about a specific interview.
    """
    try:
        # Extract interviewer ID from JWT token
        interviewer_id = _extract_user_id_from_request(request)
        
        # Find the interview
        interview_doc = interviews_col.find_one({"_id": interview_id})
        if not interview_doc:
            raise HTTPException(status_code=404, detail="Interview not found")
        
        # Verify ownership
        if str(interview_doc.get("interviewer_id")) != str(interviewer_id):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to view this interview"
            )
        
        # Get candidate details
        candidate_id = interview_doc.get("candidate_id")
        candidate_doc = None
        if candidate_id:
            candidate_doc = candidates_col.find_one({"_id": candidate_id})
        
        # Get application details
        application_id = interview_doc.get("application_id")
        application_doc = None
        if application_id:
            application_doc = applications_col.find_one({"_id": application_id})
        
        # Get project details
        project_id = interview_doc.get("project_id")
        project_doc = None
        if project_id:
            project_doc = projects_col.find_one({"_id": project_id})
        
        # Get candidate's current role
        current_role = None
        if candidate_doc and candidate_doc.get("experience"):
            exp_list = candidate_doc.get("experience", [])
            if exp_list and isinstance(exp_list, list) and len(exp_list) > 0:
                current_role = exp_list[0].get("designation")
        
        return {
            "interview_id": str(interview_doc["_id"]),
            "application_id": application_id,
            "candidate_id": candidate_id,
            "candidate_name": interview_doc.get("candidate_name") or (candidate_doc.get("name") if candidate_doc else "Unknown"),
            "candidate_email": candidate_doc.get("mail") if candidate_doc else None,
            "candidate_current_role": current_role,
            "candidate_experience_years": candidate_doc.get("total_experience_years") if candidate_doc else None,
            "job_title": interview_doc.get("job_title") or (project_doc.get("job_title") if project_doc else "Unknown Position"),
            "project_id": project_id,
            "interviewer_id": interview_doc.get("interviewer_id"),
            "scheduled_time": interview_doc.get("scheduled_time"),
            "duration": interview_doc.get("duration", 60),
            "interview_type": interview_doc.get("interview_type", "video"),
            "meeting_link": interview_doc.get("meeting_link"),
            "notes": interview_doc.get("notes"),
            "status": interview_doc.get("status", "scheduled"),
            "application_status": application_doc.get("status") if application_doc else None,
            "created_at": interview_doc.get("created_at"),
            "updated_at": interview_doc.get("updated_at")
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch interview details")
        raise HTTPException(status_code=500, detail=str(e))


# Helper functions for email notifications
async def _reschedule_existing_interview(interview_id: str, interview_data: dict, interviewer_id: str) -> dict:
    """Helper function to reschedule an existing interview"""
    
    now = datetime.utcnow().isoformat() + "Z"
    
    update_data = {
        "scheduled_time": interview_data.get("scheduled_time"),
        "duration": interview_data.get("duration", 60),
        "interview_type": interview_data.get("interview_type", "video"),
        "meeting_link": interview_data.get("meeting_link"),
        "notes": interview_data.get("notes"),
        "status": "rescheduled",
        "updated_at": now
    }
    
    # Remove None values
    update_data = {k: v for k, v in update_data.items() if v is not None}
    
    interviews_col.update_one(
        {"_id": interview_id},
        {"$set": update_data}
    )
    
    logger.info(f"Rescheduled interview {interview_id}")
    
    return {
        "success": True,
        "interview_id": interview_id,
        "message": "Interview rescheduled successfully",
        "email_sent": False
    }


async def _send_interview_invitation_email(
    candidate_doc: dict,
    interview_data: dict,
    project_doc: dict = None
) -> bool:
    """Helper function to send interview invitation email"""
    
    try:
        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            logger.warning(f"No email found for candidate {candidate_doc.get('_id')}")
            return False
        
        candidate_name = candidate_doc.get("name", "Candidate")
        job_title = interview_data.get("job_title") or (project_doc.get("job_title") if project_doc else "a position")
        
        # Format scheduled time
        scheduled_time_str = interview_data.get("scheduled_time", "")
        try:
            scheduled_dt = datetime.fromisoformat(scheduled_time_str.replace('Z', '+00:00'))
            formatted_time = scheduled_dt.strftime("%B %d, %Y at %I:%M %p %Z")
        except:
            formatted_time = scheduled_time_str
        
        duration = interview_data.get("duration", 60)
        interview_type = interview_data.get("interview_type", "video")
        meeting_link = interview_data.get("meeting_link")
        notes = interview_data.get("notes")
        
        # Email configuration
        smtp_host = os.getenv("SMTP_HOST")
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER")
        smtp_password = os.getenv("SMTP_PASSWORD")
        sender_email = os.getenv("SENDER_EMAIL", smtp_user)
        
        if not (smtp_host and smtp_user and smtp_password and sender_email):
            logger.error("Email configuration missing")
            return False
        
        subject = f"Interview Invitation: {job_title}"
        
        html_body = f"""
        <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #7c3aed;">Interview Invitation</h2>
                <p>Dear <strong>{candidate_name}</strong>,</p>
                <p>You have been invited for an interview for the position of <strong>{job_title}</strong>.</p>
                
                <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="color: #555; margin-top: 0;">Interview Details:</h3>
                    <p><strong>Date & Time:</strong> {formatted_time}</p>
                    <p><strong>Duration:</strong> {duration} minutes</p>
                    <p><strong>Interview Type:</strong> {interview_type.title()}</p>
                    {f'<p><strong>Meeting Link:</strong> <a href="{meeting_link}">{meeting_link}</a></p>' if meeting_link else ''}
                    {f'<p><strong>Additional Notes:</strong> {notes}</p>' if notes else ''}
                </div>
                
                <p>Please be prepared and join the interview on time.</p>
                <p>If you have any questions, feel free to reply to this email.</p>
                
                <p style="margin-top: 30px;">Best regards,<br>
                <strong>The Hiring Team</strong></p>
            </div>
        </body>
        </html>
        """
        
        message = emails.html(
            subject=subject,
            html=html_body,
            mail_from=sender_email,
        )
        
        response = message.send(
            to=recipient_email,
            smtp={
                "host": smtp_host,
                "port": smtp_port,
                "user": smtp_user,
                "password": smtp_password,
                "tls": True,
            },
        )
        
        if response.status_code not in (250, 251):
            logger.error(f"Failed to send interview invitation email. SMTP response: {response}")
            return False
        
        logger.info(f"Interview invitation email sent to {recipient_email}")
        return True
        
    except Exception as e:
        logger.exception(f"Error sending interview invitation email: {str(e)}")
        return False


async def _send_interview_reschedule_email(
    candidate_doc: dict,
    interview_data: dict
) -> bool:
    """Helper function to send interview reschedule email"""
    
    try:
        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            return False
        
        candidate_name = candidate_doc.get("name", "Candidate")
        job_title = interview_data.get("job_title", "the position")
        
        # Format scheduled time
        scheduled_time_str = interview_data.get("scheduled_time", "")
        try:
            scheduled_dt = datetime.fromisoformat(scheduled_time_str.replace('Z', '+00:00'))
            formatted_time = scheduled_dt.strftime("%B %d, %Y at %I:%M %p %Z")
        except:
            formatted_time = scheduled_time_str
        
        smtp_host = os.getenv("SMTP_HOST")
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER")
        smtp_password = os.getenv("SMTP_PASSWORD")
        sender_email = os.getenv("SENDER_EMAIL", smtp_user)
        
        subject = f"Interview Rescheduled: {job_title}"
        
        html_body = f"""
        <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #7c3aed;">Interview Rescheduled</h2>
                <p>Dear <strong>{candidate_name}</strong>,</p>
                <p>Your interview for <strong>{job_title}</strong> has been rescheduled.</p>
                
                <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="color: #555; margin-top: 0;">New Interview Details:</h3>
                    <p><strong>Date & Time:</strong> {formatted_time}</p>
                </div>
                
                <p>Please update your calendar accordingly.</p>
                
                <p style="margin-top: 30px;">Best regards,<br>
                <strong>The Hiring Team</strong></p>
            </div>
        </body>
        </html>
        """
        
        message = emails.html(
            subject=subject,
            html=html_body,
            mail_from=sender_email,
        )
        
        response = message.send(
            to=recipient_email,
            smtp={
                "host": smtp_host,
                "port": smtp_port,
                "user": smtp_user,
                "password": smtp_password,
                "tls": True,
            },
        )
        
        return response.status_code in (250, 251)
        
    except Exception as e:
        logger.exception(f"Error sending interview reschedule email: {str(e)}")
        return False


async def _send_interview_cancellation_email(
    candidate_doc: dict,
    interview_data: dict
) -> bool:
    """Helper function to send interview cancellation email"""
    
    try:
        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            return False
        
        candidate_name = candidate_doc.get("name", "Candidate")
        job_title = interview_data.get("job_title", "the position")
        
        smtp_host = os.getenv("SMTP_HOST")
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER")
        smtp_password = os.getenv("SMTP_PASSWORD")
        sender_email = os.getenv("SENDER_EMAIL", smtp_user)
        
        subject = f"Interview Cancelled: {job_title}"
        
        html_body = f"""
        <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #7c3aed;">Interview Cancelled</h2>
                <p>Dear <strong>{candidate_name}</strong>,</p>
                <p>Your interview for <strong>{job_title}</strong> has been cancelled.</p>
                
                <p>We apologize for any inconvenience. We will contact you soon with further updates.</p>
                
                <p style="margin-top: 30px;">Best regards,<br>
                <strong>The Hiring Team</strong></p>
            </div>
        </body>
        </html>
        """
        
        message = emails.html(
            subject=subject,
            html=html_body,
            mail_from=sender_email,
        )
        
        response = message.send(
            to=recipient_email,
            smtp={
                "host": smtp_host,
                "port": smtp_port,
                "user": smtp_user,
                "password": smtp_password,
                "tls": True,
            },
        )
        
        return response.status_code in (250, 251)
        
    except Exception as e:
        logger.exception(f"Error sending interview cancellation email: {str(e)}")
        return False

async def _send_interview_invitation_email(
    candidate_doc: dict,
    interview_data: dict,
    project_doc: dict = None
) -> bool:
    """Helper function to send interview invitation email with meeting link"""
    
    try:
        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            logger.warning(f"No email found for candidate {candidate_doc.get('_id')}")
            return False
        
        candidate_name = candidate_doc.get("name", "Candidate")
        job_title = interview_data.get("job_title") or (project_doc.get("job_title") if project_doc else "a position")
        
        # Format scheduled time
        scheduled_time_str = interview_data.get("scheduled_time", "")
        try:
            scheduled_dt = datetime.fromisoformat(scheduled_time_str.replace('Z', '+00:00'))
            formatted_time = scheduled_dt.strftime("%B %d, %Y at %I:%M %p %Z")
        except:
            formatted_time = scheduled_time_str
        
        duration = interview_data.get("duration", 60)
        interview_type = interview_data.get("interview_type", "video")
        notes = interview_data.get("notes")
        
        # Get the interview ID to use as room name
        interview_id = interview_data.get("_id") or interview_data.get("interview_id")
        
        # # Generate meeting link for candidate
        # meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5173")
        # candidate_meeting_link = f"{meet_janus_url}/?room={interview_id}&role=candidate&name={candidate_name}"
        meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5174")
        candidate_meeting_link = f"{meet_janus_url}/?room={interview_id}&role=candidate&name={candidate_name}"
        
        # Email configuration
        smtp_host = os.getenv("SMTP_HOST")
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER")
        smtp_password = os.getenv("SMTP_PASSWORD")
        sender_email = os.getenv("SENDER_EMAIL", smtp_user)
        
        if not (smtp_host and smtp_user and smtp_password and sender_email):
            logger.error("Email configuration missing")
            return False
        
        subject = f"Interview Invitation: {job_title}"
        
        html_body = f"""
        <html>
        <head>
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px; }}
                .header {{ background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px; border-radius: 10px 10px 0 0; margin: -20px -20px 20px -20px; }}
                .header h2 {{ margin: 0; }}
                .details {{ background-color: #f9f9f9; padding: 20px; border-radius: 8px; margin: 20px 0; }}
                .detail-row {{ margin-bottom: 10px; }}
                .detail-label {{ font-weight: bold; color: #555; }}
                .meeting-link {{ background-color: #e8f4fd; padding: 15px; border-radius: 8px; margin: 20px 0; text-align: center; border: 1px solid #b8daff; }}
                .meeting-link a {{ display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; font-weight: bold; margin-top: 10px; }}
                .meeting-link a:hover {{ background: linear-gradient(135deg, #764ba2 0%, #667eea 100%); }}
                .meeting-id {{ font-size: 24px; font-weight: bold; color: #4a5568; text-align: center; padding: 10px; background: white; border-radius: 5px; border: 2px dashed #cbd5e0; margin: 10px 0; }}
                .footer {{ margin-top: 30px; font-size: 12px; color: #999; text-align: center; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h2>🎯 Interview Invitation</h2>
                </div>
                
                <p>Dear <strong>{candidate_name}</strong>,</p>
                
                <p>You have been invited for an interview for the position of <strong>{job_title}</strong>.</p>
                
                <div class="details">
                    <h3 style="margin-top: 0;">Interview Details:</h3>
                    
                    <div class="detail-row">
                        <span class="detail-label">📅 Date & Time:</span> {formatted_time}
                    </div>
                    
                    <div class="detail-row">
                        <span class="detail-label">⏱️ Duration:</span> {duration} minutes
                    </div>
                    
                    <div class="detail-row">
                        <span class="detail-label">📹 Interview Type:</span> {interview_type.title()}
                    </div>
                    
                    {f'<div class="detail-row"><span class="detail-label">📝 Notes:</span> {notes}</div>' if notes else ''}
                </div>
                
                <div class="meeting-id">
                    Meeting ID: {interview_id}
                </div>
                
                <div class="meeting-link">
                    <p style="margin-bottom: 15px;"><strong>Click the button below to join your interview:</strong></p>
                    <a href="{candidate_meeting_link}" target="_blank">🔗 Join Interview Room</a>
                    <p style="margin-top: 15px; font-size: 14px; color: #666;">
                        (The meeting room will be accessible 5 minutes before the scheduled time)
                    </p>
                </div>
                
                <div style="background-color: #fff3cd; border: 1px solid #ffeeba; padding: 15px; border-radius: 8px; margin: 20px 0;">
                    <p style="margin: 0; color: #856404;">
                        <strong>⚠️ Important:</strong> Please keep this email handy. You'll need the Meeting ID 
                        or the link above to join your interview at the scheduled time.
                    </p>
                </div>
                
                <p>Best regards,<br>
                <strong>The Hiring Team</strong></p>
                
                <div class="footer">
                    <p>This is an automated message. Please do not reply to this email.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        # Plain text version for email clients that don't support HTML
        text_body = f"""
        Interview Invitation: {job_title}
        
        Dear {candidate_name},
        
        You have been invited for an interview for the position of {job_title}.
        
        Interview Details:
        - Date & Time: {formatted_time}
        - Duration: {duration} minutes
        - Interview Type: {interview_type.title()}
        {f'- Notes: {notes}' if notes else ''}
        
        Meeting ID: {interview_id}
        
        Join the interview here: {candidate_meeting_link}
        
        (The meeting room will be accessible 5 minutes before the scheduled time)
        
        Important: Please keep this information handy. You'll need the Meeting ID or the link above to join your interview.
        
        Best regards,
        The Hiring Team
        """
        
        message = emails.html(
            subject=subject,
            html=html_body,
            mail_from=sender_email,
        )
        
        # Add plain text alternative
        message.alternative = [('text/plain', text_body)]
        
        response = message.send(
            to=recipient_email,
            smtp={
                "host": smtp_host,
                "port": smtp_port,
                "user": smtp_user,
                "password": smtp_password,
                "tls": True,
            },
        )
        
        if response.status_code not in (250, 251):
            logger.error(f"Failed to send interview invitation email. SMTP response: {response}")
            return False
        
        logger.info(f"Interview invitation email sent to {recipient_email} with meeting ID: {interview_id}")
        return True
        
    except Exception as e:
        logger.exception(f"Error sending interview invitation email: {str(e)}")
        return False


async def _send_interview_reschedule_email(
    candidate_doc: dict,
    interview_data: dict
) -> bool:
    """Helper function to send interview reschedule email with updated meeting link"""
    
    try:
        recipient_email = candidate_doc.get("mail")
        if not recipient_email:
            return False
        
        candidate_name = candidate_doc.get("name", "Candidate")
        job_title = interview_data.get("job_title", "the position")
        interview_id = interview_data.get("_id") or interview_data.get("interview_id")
        
        # Format scheduled time
        scheduled_time_str = interview_data.get("scheduled_time", "")
        try:
            scheduled_dt = datetime.fromisoformat(scheduled_time_str.replace('Z', '+00:00'))
            formatted_time = scheduled_dt.strftime("%B %d, %Y at %I:%M %p %Z")
        except:
            formatted_time = scheduled_time_str
        
        # meet_janus_url = os.getenv("MEET_JANUS_URL", "http://localhost:3001")
        # meeting_link = f"{meet_janus_url}/?room={interview_id}&role=candidate&name={candidate_name}"
        meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5174")
        meeting_link = f"{meet_janus_url}/?room={interview_id}&role=candidate&name={candidate_name}"
        # Email sending logic (similar to invitation but with "Rescheduled" subject)
        # ...
        
    except Exception as e:
        logger.exception(f"Error sending interview reschedule email: {str(e)}")
        return False

@app.get("/api/interviews/{interview_id}/join-link")
async def get_interview_join_link(interview_id: str, request: Request):
    """
    Generate a join link for the interviewer to the meet-janus frontend.
    Returns URL with room=interview_id, role=interviewer, name=displayName.
    """
    user_id = _extract_user_id_from_request(request)
    
    # Fetch interview from database
    interview = interviews_col.find_one({"_id": interview_id})
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    
    # Check if user is the interviewer
    if str(interview.get("interviewer_id")) != str(user_id):
        raise HTTPException(status_code=403, detail="Not authorized to join this interview as interviewer")
    
    # Get interviewer name (from users collection or from interview data)
    # You may have a users collection; if not, use a default or get from auth context
    interviewer_name = interview.get("interviewer_name") or "Interviewer"
    
    meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5174")  # The frontend URL
    
    join_url = f"{meet_janus_url}/?room={interview_id}&role=interviewer&name={interviewer_name}"
    
    return {
        "success": True,
        "join_url": join_url,
        "room_id": interview_id,
        "role": "interviewer"
    }

@app.get("/api/interviews/{interview_id}/candidate-link")
async def get_candidate_join_link(interview_id: str, request: Request):
    """
    Generate a join link for the candidate. Used if candidate needs to re-access.
    """
    user_id = _extract_user_id_from_request(request)
    
    interview = interviews_col.find_one({"_id": interview_id})
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    
    # Check if user is the candidate (via candidates collection)
    candidate_id = interview.get("candidate_id")
    candidate = candidates_col.find_one({"_id": candidate_id})
    if not candidate or candidate.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    candidate_name = interview.get("candidate_name") or candidate.get("name", "Candidate")
    
    meet_janus_url = os.getenv("MEET_JANUS_FRONTEND_URL", "http://localhost:5174")
    join_url = f"{meet_janus_url}/?room={interview_id}&role=candidate&name={candidate_name}"
    
    return {
        "success": True,
        "join_url": join_url,
        "room_id": interview_id,
        "role": "candidate"
    }

def _extract_user_id_from_request(request: Request) -> str:
    user_id = getattr(request.state, "user_id", None)

    if not user_id:
        token = request.cookies.get("token")
        print(f"Token from cookie: {token}")  # DEBUG
        if token:
            try:
                decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                print(f"Decoded JWT: {decoded}")  # DEBUG
                user_id = (
                    decoded.get("userId")
                    or decoded.get("user_id")
                    or decoded.get("id")
                    or decoded.get("userID")
                )
                print(f"Extracted user_id: {user_id}")  # DEBUG
            except jwt.ExpiredSignatureError:
                raise HTTPException(status_code=401, detail="Token expired")
            except jwt.InvalidTokenError as e:
                print(f"JWT decode error: {e}")  # DEBUG
                raise HTTPException(status_code=401, detail="Invalid token")

    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    return user_id

@app.get("/api/candidate-get/{candidate_id}", response_model=CandidateResponse)
async def get_candidate(candidate_id: str):
    doc = candidates_col.find_one({"_id": candidate_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    # Convert ObjectId to string for JSON serialization
    doc["_id"] = str(doc["_id"])
    
    return {
        "success": True, 
        "candidate": doc,
        "vector_ids": doc.get("vector_ids", {})
    }


@app.get("/api/candidate/interviews", response_model=InterviewListResponse)
async def get_candidate_interviews(request: Request):
    """
    Get all scheduled/rescheduled interviews for the authenticated candidate.
    """
    try:
        # 1. Extract user_id from the cookie (JWT token)
        user_id = _extract_user_id_from_request(request)

        # 2. Find the candidate document associated with this user_id
        candidate_doc = candidates_col.find_one({"user_id": user_id})
        if not candidate_doc:
            # No profile yet – return empty list
            return {
                "success": True,
                "count": 0,
                "interviews": []
            }

        candidate_id = str(candidate_doc["_id"])

        # 3. Query interviews for this candidate
        cursor = interviews_col.find({
            "candidate_id": candidate_id,
            "status": {"$in": ["scheduled", "rescheduled"]}
        }).sort("scheduled_time", 1)  # soonest first

        interviews = list(cursor)

        # 4. Enrich with optional project details
        enriched = []
        for interview in interviews:
            project_id = interview.get("project_id")
            project_doc = None
            if project_id:
                project_doc = projects_col.find_one({"_id": project_id})

            enriched.append({
                "interview_id": str(interview["_id"]),
                "application_id": interview.get("application_id"),
                "candidate_id": interview.get("candidate_id"),
                "candidate_name": interview.get("candidate_name", "Unknown"),
                "candidate_email": interview.get("candidate_email"),
                "candidate_current_role": None,
                "candidate_experience_years": None,
                "job_title": interview.get("job_title") or (project_doc.get("job_title") if project_doc else "Position"),
                "project_id": project_id,
                "interviewer_id": interview.get("interviewer_id"),
                "scheduled_time": interview.get("scheduled_time"),
                "duration": interview.get("duration", 60),
                "interview_type": interview.get("interview_type", "video"),
                "meeting_link": interview.get("meeting_link"),
                "notes": interview.get("notes"),
                "status": interview.get("status"),
                "created_at": interview.get("created_at"),
                "updated_at": interview.get("updated_at"),
                "application_status": None,
            })

        return {
            "success": True,
            "count": len(enriched),
            "interviews": enriched
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to fetch candidate interviews")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

