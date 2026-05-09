import React, { useState, useRef, useEffect, useCallback } from "react";
import Janus from "janus-gateway";
import adapter from "webrtc-adapter";
import { useSearchParams } from 'react-router-dom';
import { useLocation } from 'react-router-dom';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Phone,
  Users,
  Settings,
  MessageSquare,
  Star,
  User,
  Shield,
  LogOut,
  Camera,
  Headphones,
  UserCheck,
  AlertCircle,
} from "lucide-react";
import CandidateTranscription from "../components/CandidateTranscription";
import InterviewerTranscription from "../components/InterviewerTranscription";
import InterviewAssistant from "../components/InterviewAssistant";
import CandidateVideoAnalyzer from "../components/CandidateVideoAnalyzer";
import GazeTrackingDisplay from "../components/GazeTrackingDisplay";

// Set adapter globally for Janus
if (typeof window !== "undefined") {
  window.adapter = adapter;
}

const App = () => {
  // State declarations
  const [roomName, setRoomName] = useState("");
  const [displayName, setDisplayName] = useState(
    () => `user-${crypto.randomUUID().slice(0, 5)}`,
  );
  const [userRole, setUserRole] = useState(null);
  const [status, setStatus] = useState(null);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [joinedRoomName, setJoinedRoomName] = useState(null);
  const [view, setView] = useState("lobby");
  const [debugLines, setDebugLines] = useState([]);
  const [localPreviewStream, setLocalPreviewStream] = useState(null);
  const [janusDebugMode, setJanusDebugMode] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("janus-debug") === "true";
  });
  const [remoteStreams, setRemoteStreams] = useState([]);
  const [remoteMediaState, setRemoteMediaState] = useState({});
  const [gazeData, setGazeData] = useState(null);

  // Media control states
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [searchParams] = useSearchParams();

  // Refs
  const janusRef = useRef(null);
  const janusPromiseRef = useRef(null);
  const publisherRef = useRef(null);
  const ownFeedIdRef = useRef(null);
  const privateIdRef = useRef(null);
  const hasPublishedRef = useRef(false);
  const remoteFeedsRef = useRef({});
  const remoteTrackStreamsRef = useRef({});
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationRef = useRef(null);
  const autoJoinKeyRef = useRef(null);
  // Inside component:

  const location = useLocation();


  // Find candidate stream for interviewer
  const candidateStream = React.useMemo(() => {
    if (userRole !== "interviewer") return null;
    const candidate = remoteStreams.find((stream) => {
      const label = stream.display?.toLowerCase() || "";
      return label !== displayName?.toLowerCase();
    });
    return (
      candidate?.stream ||
      (remoteStreams.length > 0 ? remoteStreams[0].stream : null)
    );
  }, [remoteStreams, userRole, displayName]);

  // Utility functions
  const logDebug = useCallback((message) => {
    const line = `${new Date().toLocaleTimeString()} ${message}`;
    setDebugLines((prev) => [line, ...prev].slice(0, 40));
    console.debug("[meeting-app]", message);
  }, []);

  const reportStatus = useCallback(
    (message) => {
      setStatus(message);
      logDebug(message);
    },
    [logDebug],
  );

  const sendPublisherConfigure = useCallback((audioEnabled, videoEnabled) => {
    const plugin = publisherRef.current;
    if (!plugin) return;
    plugin.createOffer({
      media: {
        audioRecv: false,
        videoRecv: false,
        audioSend: audioEnabled,
        videoSend: videoEnabled,
      },
      stream: localStreamRef.current ?? undefined,
      success: (jsep) => {
        plugin.send({
          message: {
            request: "configure",
            audio: audioEnabled,
            video: videoEnabled,
            update: true,
          },
          jsep,
        });
      },
      error: (err) => {
        reportStatus(`Media configure error: ${err.message ?? err}`);
      },
    });
  }, [reportStatus]);

  const publishLocalMediaStatus = useCallback(
    async (audioMuted, videoMuted) => {
      const socketId = ownFeedIdRef.current;
      const room = joinedRoomName ?? roomName;
      if (!socketId || !room) return;

      try {
        await fetchJson("/api/transcriptions/media-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomName: room,
            socketId: String(socketId),
            senderName: displayName || "guest",
            audioMuted,
            videoMuted,
            timestamp: new Date().toISOString(),
          }),
        });
      } catch (err) {
        console.error("Failed to publish media status:", err);
      }
    },
    [displayName, joinedRoomName, roomName],
  );

  useEffect(() => {
    const room = joinedRoomName ?? roomName;
    if (!room || view !== "room") return;

    let active = true;

    const pollMediaStatus = async () => {
      try {
        const payload = await fetchJson(
          `/api/transcriptions/media-status?roomName=${encodeURIComponent(room)}`,
        );
        if (!active) return;

        const statuses = payload.statuses ?? [];
        setRemoteMediaState((prev) => {
          const next = { ...prev };
          statuses.forEach((item) => {
            const feedId = Number(item.socketId);
            if (!Number.isFinite(feedId)) return;
            if (ownFeedIdRef.current && String(feedId) === String(ownFeedIdRef.current)) {
              return;
            }
            next[feedId] = {
              ...(next[feedId] ?? {}),
              audioMuted: Boolean(item.audioMuted),
              videoMuted: Boolean(item.videoMuted),
            };
          });
          return next;
        });
      } catch (err) {
        // ignore transient polling failures
      }
    };

    pollMediaStatus();
    const intervalId = setInterval(pollMediaStatus, 1000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [joinedRoomName, roomName, view]);

  const fetchJson = async (input, init) => {
    const response = await fetch(input, init);
    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || "Request failed");
    }
    return response.json();
  };

  // Audio level monitoring
  const setupAudioMonitoring = useCallback(() => {
    if (!localStreamRef.current) return;

    try {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (!audioTrack) return;

      if (!audioContextRef.current) {
        audioContextRef.current = new (
          window.AudioContext || window.webkitAudioContext
        )();
        analyserRef.current = audioContextRef.current.createAnalyser();
        analyserRef.current.fftSize = 256;

        const source = audioContextRef.current.createMediaStreamSource(
          localStreamRef.current,
        );
        source.connect(analyserRef.current);
      }

      const updateAudioLevel = () => {
        if (!analyserRef.current) return;

        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const average = sum / dataArray.length;
        const level = Math.min(100, (average / 128) * 100);
        setAudioLevel(level);

        animationRef.current = requestAnimationFrame(updateAudioLevel);
      };

      updateAudioLevel();
    } catch (error) {
      console.error("Error setting up audio monitoring:", error);
    }
  }, []);

  // Media control functions
  const toggleAudio = useCallback(async () => {
    if (!localStreamRef.current) return;

    const audioTrack = localStreamRef.current.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      const nextAudioMuted = !audioTrack.enabled;
      setIsAudioMuted(nextAudioMuted);
      const videoEnabled =
        localStreamRef.current?.getVideoTracks()[0]?.enabled ?? true;
      sendPublisherConfigure(audioTrack.enabled, videoEnabled);
      publishLocalMediaStatus(nextAudioMuted, !videoEnabled);

      if (audioTrack.enabled) {
        setupAudioMonitoring();
      } else {
        setAudioLevel(0);
        if (animationRef.current) {
          cancelAnimationFrame(animationRef.current);
        }
      }

      logDebug(`Audio ${audioTrack.enabled ? "unmuted" : "muted"}`);
    }
  }, [logDebug, publishLocalMediaStatus, sendPublisherConfigure, setupAudioMonitoring]);

  const toggleVideo = useCallback(() => {
    if (!localStreamRef.current) return;

    const videoTrack = localStreamRef.current.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      const nextVideoMuted = !videoTrack.enabled;
      setIsVideoMuted(nextVideoMuted);
      const audioEnabled =
        localStreamRef.current?.getAudioTracks()[0]?.enabled ?? true;
      sendPublisherConfigure(audioEnabled, videoTrack.enabled);
      publishLocalMediaStatus(!audioEnabled, nextVideoMuted);
      logDebug(`Video ${videoTrack.enabled ? "enabled" : "disabled"}`);
    }
  }, [logDebug, publishLocalMediaStatus, sendPublisherConfigure]);

  // Configuration loading
  const loadConfig = useCallback(async () => {
    try {
      const data = await fetchJson("/api/config");
      setConfig(data);
    } catch (err) {
      reportStatus(err.message);
    }
  }, [reportStatus]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // Media cleanup
  const cleanupLocalMedia = useCallback(() => {
    if (localStreamRef.current instanceof MediaStream) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    localStreamRef.current = null;
    setLocalPreviewStream(null);
    setIsAudioMuted(false);
    setIsVideoMuted(false);
    setAudioLevel(0);

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
    }
  }, []);

  // Remote stream management
  const addRemoteStream = useCallback((feedId, stream, display) => {
    setRemoteStreams((prev) => {
      const existing = prev.find((feed) => feed.id === feedId);
      if (existing) {
        return prev.map((feed) =>
          feed.id === feedId ? { ...feed, stream } : feed,
        );
      }
      return [...prev, { id: feedId, stream, display }];
    });
  }, []);

  const removeRemoteStream = useCallback((feedId) => {
    setRemoteStreams((prev) => prev.filter((feed) => feed.id !== feedId));
  }, []);

  const updateRemoteMediaState = useCallback((feedId, partial) => {
    setRemoteMediaState((prev) => ({
      ...prev,
      [feedId]: {
        ...(prev[feedId] ?? {}),
        ...partial,
      },
    }));
  }, []);


  // Janus instance management
  const getJanusInstance = useCallback(async () => {
    if (janusRef.current) return janusRef.current;
    if (!config) throw new Error("Janus config not ready yet");

    if (!janusPromiseRef.current) {
      janusPromiseRef.current = new Promise((resolve, reject) => {
        Janus.init({
          debug: janusDebugMode
            ? ["trace", "debug", "log", "warn", "error"]
            : ["warn", "error"],
          dependencies: Janus.useDefaultDependencies(),
          callback: () => {
            const instance = new Janus({
              server: config.janus.websocket,
              iceServers: config.iceServers,
              success: () => {
                janusRef.current = instance;
                resolve(instance);
              },
              error: (cause) => {
                janusPromiseRef.current = null;
                reject(typeof cause === "string" ? new Error(cause) : cause);
              },
              destroyed: () => {
                janusRef.current = null;
                janusPromiseRef.current = null;
                publisherRef.current = null;
                hasPublishedRef.current = false;
                remoteFeedsRef.current = {};
                cleanupLocalMedia();
                setActiveRoomId(null);
                setRemoteStreams([]);
              },
            });
          },
        });
      });
      janusPromiseRef.current.catch(() => {
        janusPromiseRef.current = null;
      });
    }
    return janusPromiseRef.current;
  }, [cleanupLocalMedia, config, janusDebugMode]);

  // Publisher functions
  const publishOwnFeed = useCallback(() => {
    const plugin = publisherRef.current;
    if (!plugin) return;

    plugin.createOffer({
      media: {
        audioRecv: false,
        videoRecv: false,
        audioSend: true,
        videoSend: true,
      },
      stream: localStreamRef.current ?? undefined,
      success: (jsep) => {
        plugin.send({
          message: hasPublishedRef.current
            ? { request: "configure", audio: true, video: true, update: true }
            : { request: "publish", audio: true, video: true },
          jsep,
        });
      },
      error: (err) => {
        reportStatus(`WebRTC publish error: ${err.message ?? err}`);
      },
    });
  }, [reportStatus]);

  const handleNewRemoteFeed = useCallback(
    (feedId, roomId, display) => {
      const janus = janusRef.current;
      if (!janus || remoteFeedsRef.current[feedId]) return;

      logDebug(
        `Attaching subscriber for feed ${feedId}${display ? ` (${display})` : ""}`,
      );

      janus.attach({
        plugin: "janus.plugin.videoroom",
        opaqueId: `react-subscriber-${feedId}`,
        success: (pluginHandle) => {
          remoteFeedsRef.current[feedId] = pluginHandle;
          const subscribe = {
            request: "join",
            room: roomId,
            ptype: "subscriber",
            feed: feedId,
          };
          if (privateIdRef.current) {
            subscribe.private_id = privateIdRef.current;
          }
          pluginHandle.send({ message: subscribe });
        },
        error: (reason) => {
          reportStatus(`Remote feed error: ${reason.message ?? reason}`);
        },
        onmessage: (msg, jsep) => {
          if (jsep) {
            remoteFeedsRef.current[feedId]?.createAnswer({
              jsep,
              media: {
                audioSend: false,
                videoSend: false,
                audioRecv: true,
                videoRecv: true,
              },
              success: (answerJsep) => {
                logDebug(`Answer created for feed ${feedId}, starting stream`);
                remoteFeedsRef.current[feedId]?.send({
                  message: { request: "start", room: roomId },
                  jsep: answerJsep,
                });
              },
              error: (err) =>
                reportStatus(`Remote SDP issue: ${err.message ?? err}`),
            });
          }
          const event = msg?.videoroom;
          if (event === "event" && msg.unpublished) {
            logDebug(`Feed ${feedId} unpublished, removing`);
            removeRemoteStream(feedId);
            if (remoteFeedsRef.current[feedId]) {
              remoteFeedsRef.current[feedId].detach();
              delete remoteFeedsRef.current[feedId];
            }
          }
        },
        onremotestream: (stream) => {
          logDebug(`Remote stream ready for feed ${feedId}`);
          addRemoteStream(feedId, stream, display);
        },
        onremotetrack: (track, on) => {
          if (!on) {
            logDebug(`Remote track removed for feed ${feedId}`);
            if (track?.kind === "audio") {
              updateRemoteMediaState(feedId, { audioMuted: true });
            } else if (track?.kind === "video") {
              updateRemoteMediaState(feedId, { videoMuted: true });
            }
            if (remoteTrackStreamsRef.current[feedId]) {
              const stream = remoteTrackStreamsRef.current[feedId];
              stream.removeTrack(track);
              if (stream.getTracks().length === 0) {
                delete remoteTrackStreamsRef.current[feedId];
                removeRemoteStream(feedId);
              }
            }
            return;
          }
          if (track.kind === "video" || track.kind === "audio") {
            const existing =
              remoteTrackStreamsRef.current[feedId] ?? new MediaStream();
            if (!existing.getTracks().includes(track)) {
              existing.addTrack(track);
            }
            remoteTrackStreamsRef.current[feedId] = existing;
            if (track.kind === "audio") {
              updateRemoteMediaState(feedId, { audioMuted: false });
            } else if (track.kind === "video") {
              updateRemoteMediaState(feedId, { videoMuted: false });
            }
            track.onmute = () => {
              if (track.kind === "audio") {
                updateRemoteMediaState(feedId, { audioMuted: true });
              } else if (track.kind === "video") {
                updateRemoteMediaState(feedId, { videoMuted: true });
              }
            };
            track.onunmute = () => {
              if (track.kind === "audio") {
                updateRemoteMediaState(feedId, { audioMuted: false });
              } else if (track.kind === "video") {
                updateRemoteMediaState(feedId, { videoMuted: false });
              }
            };
            logDebug(`Remote ${track.kind} track ready for feed ${feedId}`);
            addRemoteStream(feedId, existing, display);
          }
        },
        oncleanup: () => {
          logDebug(`Remote feed ${feedId} cleanup`);
          removeRemoteStream(feedId);
          delete remoteFeedsRef.current[feedId];
          delete remoteTrackStreamsRef.current[feedId];
          setRemoteMediaState((prev) => {
            const next = { ...prev };
            delete next[feedId];
            return next;
          });
        },
      });
    },
    [addRemoteStream, logDebug, removeRemoteStream, reportStatus, updateRemoteMediaState],
  );

  const handlePublisherMessage = useCallback(
    (msg, jsep, roomId) => {
      const event = msg?.videoroom;
      if (event === "joined") {
        ownFeedIdRef.current = msg.id ?? null;
        privateIdRef.current = msg.private_id ?? null;
        reportStatus(`Joined room ${roomId}. Publishing local media…`);
        publishLocalMediaStatus(isAudioMuted, isVideoMuted);
        publishOwnFeed();

        const publishers = (msg.publishers ?? []).filter(
          (pub) => pub.id !== ownFeedIdRef.current,
        );
        if (publishers.length > 0) {
          reportStatus(
            `Found ${publishers.length} active participant(s). Subscribing…`,
          );
        }
        publishers.forEach((pub) =>
          handleNewRemoteFeed(pub.id, roomId, pub.display),
        );
      } else if (event === "event") {
        if (msg.configured === "ok") {
          hasPublishedRef.current = true;
        }
        const publishers = (msg.publishers ?? []).filter(
          (pub) => pub.id !== ownFeedIdRef.current,
        );
        if (publishers.length > 0) {
          reportStatus(
            `New participant event for ${publishers.length} feed(s). Subscribing…`,
          );
        }
        publishers.forEach((pub) =>
          handleNewRemoteFeed(pub.id, roomId, pub.display),
        );

        if (msg.leaving) {
          const feedId = msg.leaving;
          if (remoteFeedsRef.current[feedId]) {
            remoteFeedsRef.current[feedId].detach();
            delete remoteFeedsRef.current[feedId];
            removeRemoteStream(feedId);
            setRemoteMediaState((prev) => {
              const next = { ...prev };
              delete next[feedId];
              return next;
            });
          }
        }
      }
      if (jsep && publisherRef.current) {
        publisherRef.current.handleRemoteJsep({ jsep });
      }
    },
    [
      handleNewRemoteFeed,
      isAudioMuted,
      isVideoMuted,
      publishLocalMediaStatus,
      publishOwnFeed,
      removeRemoteStream,
      reportStatus,
    ],
  );

  const attachPublisher = useCallback(
    async (roomId, friendlyName) => {
      const janus = await getJanusInstance();
      return new Promise((resolve, reject) => {
        janus.attach({
          plugin: "janus.plugin.videoroom",
          opaqueId: `react-publisher-${Janus.randomString(6)}`,
          success: (pluginHandle) => {
            publisherRef.current = pluginHandle;
            const register = {
              request: "join",
              room: roomId,
              ptype: "publisher",
              display: friendlyName,
            };
            pluginHandle.send({ message: register });
            resolve();
          },
          error: (cause) =>
            reject(new Error(cause.message ?? "Unable to attach publisher")),
          onlocalstream: (stream) => {
            localStreamRef.current = stream;
            setLocalPreviewStream(stream);
            if (localVideoRef.current) {
              localVideoRef.current.srcObject = stream;
            }
            setupAudioMonitoring();
          },
          onmessage: (msg, jsep) => handlePublisherMessage(msg, jsep, roomId),
          oncleanup: () => {
            hasPublishedRef.current = false;
            cleanupLocalMedia();
          },
        });
      });
    },
    [
      cleanupLocalMedia,
      getJanusInstance,
      handlePublisherMessage,
      setupAudioMonitoring,
    ],
  );

  // Room management
  const leaveRoom = useCallback(
    ({ silent = false } = {}) => {
      if (!silent) reportStatus("Leaving room…");

      if (publisherRef.current) {
        publisherRef.current.send({ message: { request: "leave" } });
        publisherRef.current.hangup();
        publisherRef.current.detach();
        publisherRef.current = null;
      }
      hasPublishedRef.current = false;

      Object.values(remoteFeedsRef.current).forEach((feed) => feed.detach());
      remoteFeedsRef.current = {};
      setRemoteMediaState({});
      cleanupLocalMedia();
      setRemoteStreams([]);
      setActiveRoomId(null);
      setJoinedRoomName(null);
      ownFeedIdRef.current = null;
      privateIdRef.current = null;
      setView("lobby");
    },
    [cleanupLocalMedia, reportStatus],
  );

  const ensureRoom = useCallback(async (targetName) => {
    const payload = await fetchJson(`/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: targetName }),
    });
    const details = payload.room;
    const roomId = details.roomId ?? details.room;
    return {
      roomId,
      description: details.description ?? targetName,
      maxPublishers: details.max_publishers ?? details.maxPublishers,
    };
  }, []);

  const handleRoomSubmit = useCallback(
    async (event) => {
      event.preventDefault();
      if (!roomName.trim()) {
        reportStatus("Provide a room name first");
        return;
      }

      setLoading(true);
      reportStatus("Contacting Janus…");

      try {
        if (!localStreamRef.current) {
          const constraints = { audio: true, video: { facingMode: "user" } };
          localStreamRef.current =
            await navigator.mediaDevices.getUserMedia(constraints);
          setLocalPreviewStream(localStreamRef.current);
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
        }

        const trimmedName = roomName.trim();
        const summary = await ensureRoom(trimmedName);
        reportStatus(`Room "${summary.description}" is ready. Joining now…`);
        setActiveRoomId(summary.roomId);
        setJoinedRoomName(summary.description ?? trimmedName);
        setJoining(true);

        await attachPublisher(summary.roomId, displayName.trim() || "guest");
        setView("room");
      } catch (err) {
        reportStatus(err.message);
        setActiveRoomId(null);
      } finally {
        setJoining(false);
        setLoading(false);
      }
    },
    [attachPublisher, displayName, ensureRoom, reportStatus, roomName],
  );

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const roomParam = params.get("room")?.trim();
    const roleParam = params.get("role");
    const nameParam = params.get("name")?.trim();

    if (roomParam) setRoomName(roomParam);
    if (roleParam && (roleParam === "interviewer" || roleParam === "candidate")) {
      setUserRole(roleParam);
    }
    if (nameParam) setDisplayName(nameParam);

    // Guard auto-join so URL launches are idempotent in StrictMode and re-renders.
    if (roomParam && roleParam && nameParam) {
      const joinKey = `${roomParam}|${roleParam}|${nameParam}`;
      if (autoJoinKeyRef.current === joinKey) return;
      autoJoinKeyRef.current = joinKey;

      const timer = setTimeout(() => {
        if (view === "room" || joining || publisherRef.current) return;
        const fakeEvent = { preventDefault: () => {} };
        handleRoomSubmit(fakeEvent);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [location.search, handleRoomSubmit, joining, view]);


  // Cleanup effects
  useEffect(() => {
    return () => {
      leaveRoom({ silent: true });
      if (janusRef.current) {
        janusRef.current.destroy();
      }
    };
  }, [leaveRoom]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "janus-debug",
        janusDebugMode ? "true" : "false",
      );
    }
    if (janusRef.current) {
      janusRef.current.destroy();
    }
  }, [janusDebugMode]);

  // Memoized values
  const isReadyToPublish = Boolean(activeRoomId && publisherRef.current);
  const participantList = React.useMemo(() => {
    const base = activeRoomId
      ? [
        {
          id: "local",
          display: displayName || "You",
          audioMuted: isAudioMuted,
          videoMuted: isVideoMuted,
        },
      ]
      : [];
    const remote = remoteStreams.map((feed) => ({
      id: `remote-${feed.id}`,
      display: feed.display ?? `Participant ${feed.id}`,
      audioMuted: remoteMediaState[feed.id]?.audioMuted ?? false,
      videoMuted: remoteMediaState[feed.id]?.videoMuted ?? false,
    }));
    return [...base, ...remote];
  }, [activeRoomId, displayName, isAudioMuted, isVideoMuted, remoteMediaState, remoteStreams]);

  const debugSteps = React.useMemo(
    () => [
      "1. Validate backend → run curl http://localhost:4000/health to ensure the Node API is up.",
      "2. Validate Janus → run docker logs janus --tail 50 and look for transport/plugin errors.",
      "3. Use the browser devtools console for [janus-ui] lines and WebRTC errors.",
      "4. If media fails, reload tabs and ensure camera/mic permissions are granted.",
    ],
    [],
  );

  // Local video playback effect
  useEffect(() => {
    if (localVideoRef.current && localPreviewStream) {
      localVideoRef.current.srcObject = localPreviewStream;
      localVideoRef.current.play().catch((err) => {
        console.error("Error playing local video:", err);
      });
    }
  }, [localPreviewStream, view]);

  return (
    <div className="min-h-screen bg-gray-50">
      {view === "lobby" && (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 p-4">
          <div className="max-w-md w-full bg-white/10 backdrop-blur-xl rounded-3xl shadow-2xl p-8 border border-white/20">
            <div className="text-center mb-8">
              <div className="flex justify-center mb-4">
                <div className="w-20 h-20 bg-gradient-to-br from-purple-400 to-pink-600 rounded-2xl flex items-center justify-center shadow-lg shadow-purple-500/30">
                  <Video className="w-10 h-10 text-white" />
                </div>
              </div>
              <h1 className="text-4xl font-bold bg-gradient-to-r from-white to-purple-200 bg-clip-text text-transparent mb-2">
                Join Interview Room
              </h1>
              <p className="text-purple-200/80">
                Select your role and enter meeting details
              </p>
            </div>

            {!userRole ? (
              <div className="space-y-6">
                <h2 className="text-lg font-semibold text-white/90 text-center tracking-wide">
                  SELECT YOUR ROLE
                </h2>
                <div className="grid grid-cols-2 gap-4">
                  <button
                    type="button"
                    className="group relative p-6 bg-white/5 rounded-2xl border border-white/10 hover:border-purple-400 hover:bg-white/10 transition-all duration-300 backdrop-blur-sm overflow-hidden"
                    onClick={() => setUserRole("interviewer")}
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-purple-500/20 to-pink-500/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                    <div className="relative flex flex-col items-center">
                      <div className="w-14 h-14 bg-gradient-to-br from-purple-500 to-pink-500 rounded-full flex items-center justify-center mb-3 shadow-lg shadow-purple-500/30">
                        <Shield className="w-7 h-7 text-white" />
                      </div>
                      <span className="font-semibold text-white mb-1">
                        Interviewer
                      </span>
                      <span className="text-xs text-purple-200/70 text-center">
                        Conduct interviews
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="group relative p-6 bg-white/5 rounded-2xl border border-white/10 hover:border-emerald-400 hover:bg-white/10 transition-all duration-300 backdrop-blur-sm overflow-hidden"
                    onClick={() => setUserRole("candidate")}
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/20 to-teal-500/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                    <div className="relative flex flex-col items-center">
                      <div className="w-14 h-14 bg-gradient-to-br from-emerald-400 to-teal-500 rounded-full flex items-center justify-center mb-3 shadow-lg shadow-emerald-500/30">
                        <User className="w-7 h-7 text-white" />
                      </div>
                      <span className="font-semibold text-white mb-1">
                        Candidate
                      </span>
                      <span className="text-xs text-emerald-200/70 text-center">
                        Participate in interview
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRoomSubmit} className="space-y-6">
                <div className="flex items-center justify-between bg-white/5 backdrop-blur-sm p-4 rounded-2xl border border-white/10">
                  <div className="flex items-center space-x-4">
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center shadow-lg ${userRole === "interviewer"
                          ? "bg-gradient-to-br from-purple-500 to-pink-500 shadow-purple-500/30"
                          : "bg-gradient-to-br from-emerald-400 to-teal-500 shadow-emerald-500/30"
                        }`}
                    >
                      {userRole === "interviewer" ? (
                        <Shield className="w-6 h-6 text-white" />
                      ) : (
                        <User className="w-6 h-6 text-white" />
                      )}
                    </div>
                    <div>
                      <span className="font-semibold text-white">
                        {userRole === "interviewer"
                          ? "Interviewer"
                          : "Candidate"}
                      </span>
                      <p className="text-sm text-white/60">Your role</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="px-4 py-2 text-sm text-white/70 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition-colors duration-200"
                    onClick={() => setUserRole(null)}
                  >
                    Change
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-white/80 mb-2 ml-1">
                      Room Name
                    </label>
                    <input
                      type="text"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      className="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all duration-200 text-white placeholder-white/40 backdrop-blur-sm"
                      placeholder="e.g., technical-interview-001"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-white/80 mb-2 ml-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all duration-200 text-white placeholder-white/40 backdrop-blur-sm"
                      placeholder="Enter your display name"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || joining}
                  className="w-full py-4 bg-gradient-to-r from-purple-500 to-pink-600 text-white font-semibold rounded-xl hover:from-purple-600 hover:to-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-300 flex items-center justify-center shadow-lg shadow-purple-500/30 transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  {loading || joining ? (
                    <>
                      <svg
                        className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        />
                      </svg>
                      Joining Meeting...
                    </>
                  ) : (
                    "Join Meeting"
                  )}
                </button>

                {status && (
                  <div className="p-4 bg-purple-500/20 border border-purple-500/30 rounded-xl backdrop-blur-sm">
                    <p className="text-sm text-purple-200 flex items-center">
                      <AlertCircle className="w-4 h-4 mr-2 flex-shrink-0" />
                      <span>{status}</span>
                    </p>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {view === "room" && (
        <div className="h-screen flex flex-col bg-white">
          {/* Header */}
          <header className="bg-white border-b border-gray-200 px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center">
                    <Video className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">
                      {joinedRoomName ?? roomName}
                    </h2>
                    <p className="text-sm text-gray-500 flex items-center">
                      <Users className="w-4 h-4 mr-1" />
                      {participantList.length} participant
                      {participantList.length !== 1 ? "s" : ""}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <div className="flex items-center space-x-2 px-4 py-2 bg-gray-50 rounded-lg">
                  <div
                    className={`w-2 h-2 rounded-full ${isAudioMuted ? "bg-red-500" : "bg-green-500"}`}
                  ></div>
                  <span className="text-sm text-gray-600">{displayName}</span>
                </div>
                <button
                  onClick={() => leaveRoom()}
                  className="px-4 py-2 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg font-medium transition-colors flex items-center"
                >
                  <LogOut className="w-4 h-4 mr-2" />
                  Leave
                </button>
              </div>
            </div>
          </header>

          {/* Main Content */}
          <div className="flex-1 flex overflow-hidden">
            {/* Video Grid Area */}
            <main className="flex-1 p-6 overflow-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-7xl mx-auto">
                {/* Local Video */}
                <div className="relative bg-gray-900 rounded-2xl overflow-hidden aspect-video">
                  {localPreviewStream ? (
                    <>
                      <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover"
                      />
                      {/* Video overlay */}
                      <div className="absolute top-4 left-4 right-4 flex justify-between">
                        <div className="flex items-center space-x-2 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
                          <div
                            className={`w-2 h-2 rounded-full ${isAudioMuted ? "bg-red-500" : "bg-green-500"}`}
                          ></div>
                          <span className="text-white text-sm font-medium">
                            {displayName} (You)
                          </span>
                        </div>
                        {isVideoMuted && (
                          <div className="bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
                            <span className="text-white text-sm font-medium">
                              Camera Off
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Audio level indicator */}
                      {!isAudioMuted && (
                        <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2">
                          <div className="flex items-center space-x-1">
                            {[1, 2, 3, 4, 5].map((level) => (
                              <div
                                key={level}
                                className={`w-1 rounded-full transition-all duration-150 ${audioLevel > level * 20
                                    ? "bg-green-500"
                                    : "bg-gray-600"
                                  }`}
                                style={{
                                  height: `${level * 4}px`,
                                  opacity: audioLevel > level * 20 ? 1 : 0.3,
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="text-center">
                        <div className="w-16 h-16 bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-4">
                          <Camera className="w-8 h-8 text-gray-400" />
                        </div>
                        <p className="text-gray-400 font-medium">
                          Camera preview loading...
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Remote Videos */}
                {remoteStreams.map((feed) => {
                  const isCandidate =
                    feed.display?.toLowerCase().includes("candidate") ||
                    (userRole === "interviewer" &&
                      feed.display?.toLowerCase() !==
                      displayName?.toLowerCase());
                  return (
                    <RemoteVideoTile
                      key={feed.id}
                      stream={feed.stream}
                      label={feed.display ?? `Participant ${feed.id}`}
                      isCandidate={isCandidate}
                      isVideoMuted={remoteMediaState[feed.id]?.videoMuted ?? false}
                      isAudioMuted={remoteMediaState[feed.id]?.audioMuted ?? false}
                    />
                  );
                })}

                {/* Empty state for no remote streams */}
                {remoteStreams.length === 0 && (
                  <div className="col-span-2 bg-gradient-to-br from-gray-50 to-gray-100 rounded-2xl p-8 flex flex-col items-center justify-center aspect-video">
                    <div className="w-20 h-20 bg-blue-100 rounded-full flex items-center justify-center mb-6">
                      <Users className="w-10 h-10 text-blue-600" />
                    </div>
                    <h3 className="text-xl font-semibold text-gray-800 mb-2">
                      Waiting for others
                    </h3>
                    <p className="text-gray-600 text-center max-w-md">
                      Share the room name with others to join this meeting
                    </p>
                  </div>
                )}
              </div>
            </main>

            {/* Sidebar */}
            <aside className="w-96 border-l border-gray-200 bg-white overflow-hidden flex flex-col">
              {/* Participants Panel */}
              <div className="p-6 border-b border-gray-200">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <UserCheck className="w-5 h-5 mr-2" />
                    Participants ({participantList.length})
                  </h3>
                  <span className="px-3 py-1 bg-blue-100 text-blue-700 text-sm font-medium rounded-full">
                    {participantList.length} online
                  </span>
                </div>

                <div className="space-y-3 max-h-60 overflow-y-auto">
                  {participantList.map((person) => (
                    <div
                      key={person.id}
                      className="flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg transition-colors"
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-8 h-8 bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full flex items-center justify-center">
                          <span className="text-white text-sm font-medium">
                            {person.display.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">
                            {person.display}
                          </p>
                          <p className="text-sm text-gray-500">
                            {person.id === "local" ? "You" : "Connected"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2">
                        {person.audioMuted && (
                          <span className="px-2 py-1 bg-red-100 text-red-700 text-xs rounded">
                            Muted
                          </span>
                        )}
                        {person.videoMuted && (
                          <span className="px-2 py-1 bg-gray-200 text-gray-700 text-xs rounded">
                            Camera Off
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Media Controls */}
              <div className="p-6 border-b border-gray-200">
                <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                  <Settings className="w-5 h-5 mr-2" />
                  Media Controls
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={toggleAudio}
                    className={`p-4 rounded-xl flex flex-col items-center justify-center transition-all ${isAudioMuted
                        ? "bg-red-50 border-2 border-red-200 text-red-700"
                        : "bg-blue-50 border-2 border-blue-200 text-blue-700 hover:bg-blue-100"
                      }`}
                  >
                    {isAudioMuted ? (
                      <MicOff className="w-6 h-6 mb-2" />
                    ) : (
                      <Mic className="w-6 h-6 mb-2" />
                    )}
                    <span className="text-sm font-medium">
                      {isAudioMuted ? "Unmute" : "Mute"}
                    </span>
                  </button>

                  <button
                    onClick={toggleVideo}
                    className={`p-4 rounded-xl flex flex-col items-center justify-center transition-all ${isVideoMuted
                        ? "bg-red-50 border-2 border-red-200 text-red-700"
                        : "bg-blue-50 border-2 border-blue-200 text-blue-700 hover:bg-blue-100"
                      }`}
                  >
                    {isVideoMuted ? (
                      <VideoOff className="w-6 h-6 mb-2" />
                    ) : (
                      <Video className="w-6 h-6 mb-2" />
                    )}
                    <span className="text-sm font-medium">
                      {isVideoMuted ? "Start Video" : "Stop Video"}
                    </span>
                  </button>

                </div>
              </div>

              {/* Transcription & Analysis Panels */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-purple-100">
                {userRole === "candidate" && localPreviewStream && (
                  <CandidateTranscription
                    localStream={localPreviewStream}
                    userName={displayName}
                    socketId={ownFeedIdRef.current?.toString() || null}
                  />
                )}
                {userRole === "interviewer" && localPreviewStream && (
                  <InterviewerTranscription
                    localStream={localPreviewStream}
                    userName={displayName}
                    socketId={ownFeedIdRef.current?.toString() || null}
                  />
                )}

                {/* Candidate Video Analyzer for Interviewer */}
                {userRole === "interviewer" && candidateStream && (
                  <CandidateVideoAnalyzer
                    candidateStream={candidateStream}
                    sessionId={
                      activeRoomId
                        ? `candidate-${activeRoomId}`
                        : `candidate-default`
                    }
                    onGazeData={setGazeData}
                  />
                )}

                {/* Gaze Tracking Display for Interviewer */}
                {userRole === "interviewer" && (
                  <GazeTrackingDisplay
                    gazeData={gazeData}
                    candidateSessionId={
                      activeRoomId ? `candidate-${activeRoomId}` : undefined
                    }
                  />
                )}
              </div>
            </aside>
          </div>

          {/* Bottom Control Bar */}
          <div className="border-t border-gray-200 bg-white p-4">
            <div className="flex items-center justify-between max-w-4xl mx-auto">
              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-2">
                  <div
                    className={`w-3 h-3 rounded-full ${isAudioMuted ? "bg-red-500" : "bg-green-500"}`}
                  ></div>
                  <span className="text-sm text-gray-600">
                    {isAudioMuted ? "Microphone Off" : "Microphone On"}
                  </span>
                </div>

                <div className="flex items-center space-x-2">
                  <div
                    className={`w-3 h-3 rounded-full ${isVideoMuted ? "bg-red-500" : "bg-green-500"}`}
                  ></div>
                  <span className="text-sm text-gray-600">
                    {isVideoMuted ? "Camera Off" : "Camera On"}
                  </span>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <button
                  onClick={toggleAudio}
                  className={`p-3 rounded-full ${isAudioMuted
                      ? "bg-red-100 text-red-600 hover:bg-red-200"
                      : "bg-blue-100 text-blue-600 hover:bg-blue-200"
                    } transition-colors`}
                >
                  {isAudioMuted ? (
                    <MicOff className="w-5 h-5" />
                  ) : (
                    <Mic className="w-5 h-5" />
                  )}
                </button>

                <button
                  onClick={toggleVideo}
                  className={`p-3 rounded-full ${isVideoMuted
                      ? "bg-red-100 text-red-600 hover:bg-red-200"
                      : "bg-blue-100 text-blue-600 hover:bg-blue-200"
                    } transition-colors`}
                >
                  {isVideoMuted ? (
                    <VideoOff className="w-5 h-5" />
                  ) : (
                    <Video className="w-5 h-5" />
                  )}
                </button>

                <button
                  onClick={() => leaveRoom()}
                  className="p-3 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors"
                >
                  <Phone className="w-5 h-5 rotate-135" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interview Assistant (Full width for Interviewer) */}
      {view === "room" && userRole === "interviewer" && (
        <div
          className="bg-white border-t border-gray-200 shadow-lg"
          style={{ height: "400px" }}
        >
          <InterviewAssistant
            localStream={localPreviewStream}
            userName={displayName}
            socketId={ownFeedIdRef.current?.toString() || null}
          />
        </div>
      )}
    </div>
  );
};

// RemoteVideoTile Component
const RemoteVideoTile = ({
  stream,
  label,
  isCandidate = false,
  isVideoMuted = false,
  isAudioMuted = false,
}) => {
  const videoRef = useRef(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVideoStalled, setIsVideoStalled] = useState(false);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationRef = useRef(null);
  const frameWatchIntervalRef = useRef(null);
  const frameCallbackRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }

    // Monitor remote audio levels
    if (stream) {
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        setupAudioMonitoring(stream);
      }
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      if (frameWatchIntervalRef.current) {
        clearInterval(frameWatchIntervalRef.current);
        frameWatchIntervalRef.current = null;
      }
      if (
        videoRef.current &&
        frameCallbackRef.current &&
        typeof videoRef.current.cancelVideoFrameCallback === "function"
      ) {
        videoRef.current.cancelVideoFrameCallback(frameCallbackRef.current);
        frameCallbackRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, [stream]);

  useEffect(() => {
    const videoEl = videoRef.current;
    const videoTrack = stream?.getVideoTracks?.()[0];

    if (!videoEl || !videoTrack || isVideoMuted) {
      setIsVideoStalled(false);
      return;
    }

    if (typeof videoEl.requestVideoFrameCallback !== "function") {
      setIsVideoStalled(false);
      return;
    }

    let lastFrameTs = Date.now();

    const onFrame = () => {
      lastFrameTs = Date.now();
      frameCallbackRef.current = videoEl.requestVideoFrameCallback(onFrame);
    };

    frameCallbackRef.current = videoEl.requestVideoFrameCallback(onFrame);
    frameWatchIntervalRef.current = setInterval(() => {
      const stalled = Date.now() - lastFrameTs > 1800;
      setIsVideoStalled(stalled);
    }, 500);

    return () => {
      if (frameWatchIntervalRef.current) {
        clearInterval(frameWatchIntervalRef.current);
        frameWatchIntervalRef.current = null;
      }
      if (
        videoEl &&
        frameCallbackRef.current &&
        typeof videoEl.cancelVideoFrameCallback === "function"
      ) {
        videoEl.cancelVideoFrameCallback(frameCallbackRef.current);
        frameCallbackRef.current = null;
      }
      setIsVideoStalled(false);
    };
  }, [isVideoMuted, stream]);

  const showCameraOff = isVideoMuted || isVideoStalled;
  const showMicOff = isAudioMuted;

  const setupAudioMonitoring = (stream) => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (
          window.AudioContext || window.webkitAudioContext
        )();
        analyserRef.current = audioContextRef.current.createAnalyser();
        analyserRef.current.fftSize = 256;

        const source = audioContextRef.current.createMediaStreamSource(stream);
        source.connect(analyserRef.current);
      }

      const checkAudioLevel = () => {
        if (!analyserRef.current) return;

        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const average = sum / dataArray.length;

        setIsSpeaking(average > 10); // Threshold for speaking detection

        animationRef.current = requestAnimationFrame(checkAudioLevel);
      };

      checkAudioLevel();
    } catch (error) {
      console.error("Error setting up remote audio monitoring:", error);
    }
  };

  return (
    <div className="relative bg-gray-900 rounded-2xl overflow-hidden aspect-video group w-2xl h-max">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className="w-full h-full object-cover"
      />
      {showCameraOff && (
        <div className="absolute inset-0 bg-black/85 flex items-center justify-center">
          <div className="text-center">
            <div className="w-14 h-14 bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-3">
              <VideoOff className="w-7 h-7 text-gray-300" />
            </div>
            <p className="text-gray-200 text-sm font-medium">Camera Off</p>
          </div>
        </div>
      )}

      {/* Participant info overlay */}
      <div className="absolute top-4 left-4 right-4 flex justify-between items-start">
        <div className="flex items-center space-x-2 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
          <div
            className={`w-2 h-2 rounded-full ${isSpeaking ? "bg-green-500 animate-pulse" : "bg-gray-400"}`}
          ></div>
          <span className="text-white text-sm font-medium">{label}</span>
          {isCandidate && (
            <span className="px-2 py-0.5 bg-yellow-100 text-yellow-800 text-xs rounded-full ml-2">
              Candidate
            </span>
          )}
          {showMicOff && (
            <span className="ml-1 inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-500/90">
              <MicOff className="w-3.5 h-3.5 text-white" />
            </span>
          )}
        </div>
        {(isAudioMuted || isVideoMuted) && (
          <div className="bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full text-white text-xs">
            {isAudioMuted && "Muted"}{isAudioMuted && isVideoMuted ? " • " : ""}{isVideoMuted && "Camera Off"}
          </div>
        )}
      </div>

      {/* Audio level indicator */}
      {isSpeaking && !showMicOff && (
        <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2">
          <div className="flex items-center space-x-1">
            {[1, 2, 3, 4, 5].map((level) => (
              <div
                key={level}
                className="w-1 bg-green-500 rounded-full animate-pulse"
                style={{
                  height: `${level * 4}px`,
                  animationDelay: `${level * 100}ms`,
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
