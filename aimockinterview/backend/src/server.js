const app = require("./app");
const { connectDb } = require("./config/db");
const { port } = require("./config/env");

async function bootstrap() {
  try {
    await connectDb();
    app.listen(port, () => {
      console.log(`Backend listening on http://localhost:${port}`);
    });
  } catch (error) {
    console.error("Failed to start backend:", error);
    process.exit(1);
  }
}

bootstrap();

