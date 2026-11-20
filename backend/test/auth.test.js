import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));

async function unusedPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}

async function waitForApi(baseUrl, child) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Authentication API exited before startup.");
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error("Authentication API did not become ready.");
}

async function jsonRequest(baseUrl, path, body, cookie) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    response,
    body: await response.json(),
    cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
  };
}

test("customer registration, login, sessions, validation, and rate limiting", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cineshield-auth-test-"));
  const port = await unusedPort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataFile = join(directory, "records.json");
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      CINESHIELD_STORAGE_MODE: "json",
      CINESHIELD_DATA_FILE: dataFile,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitForApi(baseUrl, child);
    const email = "auth-regression@example.test";
    const password = "ValidPassword123!";

    const invalidEmail = await jsonRequest(baseUrl, "/api/auth/register", {
      email: "not-an-email",
      password,
    });
    assert.equal(invalidEmail.response.status, 422);

    const shortPassword = await jsonRequest(baseUrl, "/api/auth/register", {
      email,
      password: "short",
    });
    assert.equal(shortPassword.response.status, 422);

    const registration = await jsonRequest(baseUrl, "/api/auth/register", { email, password });
    assert.equal(registration.response.status, 201);
    assert.equal(registration.body.user.email, email);
    assert.ok(registration.cookie);

    const persisted = JSON.parse(await readFile(dataFile, "utf8"));
    const persistedUser = persisted.users.find((user) => user.email === email);
    assert.ok(persistedUser);
    assert.equal(typeof persistedUser.passwordHash, "string");
    assert.equal("password" in persistedUser, false);

    const duplicate = await jsonRequest(baseUrl, "/api/auth/register", { email, password });
    assert.equal(duplicate.response.status, 409);

    const login = await jsonRequest(baseUrl, "/api/auth/login", { email, password });
    assert.equal(login.response.status, 200);
    assert.ok(login.cookie);

    const incorrectLogin = await jsonRequest(baseUrl, "/api/auth/login", {
      email,
      password: "WrongPassword123!",
    });
    assert.equal(incorrectLogin.response.status, 401);

    const unauthenticatedMe = await jsonRequest(baseUrl, "/api/auth/me");
    assert.equal(unauthenticatedMe.response.status, 401);

    const authenticatedMe = await jsonRequest(baseUrl, "/api/auth/me", undefined, login.cookie);
    assert.equal(authenticatedMe.response.status, 200);
    assert.equal(authenticatedMe.body.user.email, email);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await jsonRequest(baseUrl, "/api/auth/login", {
        email,
        password: "WrongPassword123!",
      });
      assert.equal(response.response.status, 401);
    }
    const rateLimited = await jsonRequest(baseUrl, "/api/auth/login", {
      email,
      password: "WrongPassword123!",
    });
    assert.equal(rateLimited.response.status, 429);
    assert.match(rateLimited.body.error, /Too many account attempts/);
  } finally {
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
