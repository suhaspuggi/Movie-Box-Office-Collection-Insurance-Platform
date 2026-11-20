import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import {
  connectDB,
  disableRetryableWrites,
  supportsMongoTransactions,
} from "../src/db.js";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));

test("connectDB uses JSON storage by default", async () => {
  const originalURI = process.env.MONGODB_URI;
  const originalMode = process.env.CINESHIELD_STORAGE_MODE;
  delete process.env.MONGODB_URI;
  delete process.env.CINESHIELD_STORAGE_MODE;
  try {
    assert.deepEqual(await connectDB(), { mode: "json" });
  } finally {
    if (originalURI === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalURI;
    if (originalMode === undefined) delete process.env.CINESHIELD_STORAGE_MODE;
    else process.env.CINESHIELD_STORAGE_MODE = originalMode;
  }
});

test("connectDB passes MONGODB_URI to Mongoose", async () => {
  const originalURI = process.env.MONGODB_URI;
  const originalMode = process.env.CINESHIELD_STORAGE_MODE;
  const originalConnect = mongoose.connect;
  const expectedURI = "mongodb://127.0.0.1:27017/cineshield-test";
  let receivedURI;
  let receivedOptions;
  process.env.MONGODB_URI = expectedURI;
  process.env.CINESHIELD_STORAGE_MODE = "mongodb";
  mongoose.connect = async (uri, options) => {
    receivedURI = uri;
    receivedOptions = options;
    return mongoose;
  };
  try {
    await connectDB();
    assert.equal(receivedURI, `${expectedURI}?retryWrites=false`);
    assert.deepEqual(receivedOptions, { retryWrites: false });
  } finally {
    mongoose.connect = originalConnect;
    if (originalURI === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalURI;
    if (originalMode === undefined) delete process.env.CINESHIELD_STORAGE_MODE;
    else process.env.CINESHIELD_STORAGE_MODE = originalMode;
  }
});

test("disableRetryableWrites preserves URI options without duplicates", () => {
  assert.equal(
    disableRetryableWrites("mongodb+srv://cluster.example/cineshield?tls=true"),
    "mongodb+srv://cluster.example/cineshield?tls=true&retryWrites=false",
  );
  assert.equal(
    disableRetryableWrites("mongodb://127.0.0.1:27017/cineshield?retryWrites=true&w=majority"),
    "mongodb://127.0.0.1:27017/cineshield?retryWrites=false&w=majority",
  );
});

test("transaction support is enabled only for replica sets and sharded deployments", () => {
  const connection = (type) => ({
    getClient: () => ({ topology: { description: { type } } }),
  });
  assert.equal(supportsMongoTransactions(connection("Standalone")), false);
  assert.equal(supportsMongoTransactions(connection("ReplicaSetWithPrimary")), true);
  assert.equal(supportsMongoTransactions(connection("Sharded")), true);
});

test("server does not listen when the MongoDB connection fails", async () => {
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      CINESHIELD_STORAGE_MODE: "mongodb",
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
