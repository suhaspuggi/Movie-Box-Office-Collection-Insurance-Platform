import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import { connectDB } from "../src/db.js";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));

test("connectDB requires MONGODB_URI", async () => {
  const originalURI = process.env.MONGODB_URI;
  delete process.env.MONGODB_URI;
  try {
    await assert.rejects(connectDB(), /MONGODB_URI is missing/);
  } finally {
    if (originalURI === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalURI;
  }
});

test("connectDB passes MONGODB_URI to Mongoose", async () => {
  const originalURI = process.env.MONGODB_URI;
  const originalConnect = mongoose.connect;
  const expectedURI = "mongodb://127.0.0.1:27017/cineshield-test";
  let receivedURI;
  process.env.MONGODB_URI = expectedURI;
  mongoose.connect = async (uri) => {
    receivedURI = uri;
    return mongoose;
  };
  try {
    await connectDB();
    assert.equal(receivedURI, expectedURI);
  } finally {
    mongoose.connect = originalConnect;
    if (originalURI === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalURI;
  }
});

test("server does not listen when the MongoDB connection fails", async () => {
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      MONGODB_URI: "not-a-mongodb-uri",
      PORT: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });

  const exited = once(child, "exit");
  let timeout;
  const result = await Promise.race([
    exited,
    new Promise((resolve) => {
      timeout = setTimeout(() => resolve(null), 10000);
    }),
  ]);
  clearTimeout(timeout);
  if (result === null) {
    child.kill();
    await exited;
    assert.fail("Server remained running after MongoDB connection failure.");
  }
  assert.equal(result[0], 1);
  assert.match(output, /MongoDB connection failed/);
  assert.doesNotMatch(output, /CineShield API listening/);
});
