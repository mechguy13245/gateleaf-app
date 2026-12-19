import { handleWorkspace } from "../../src/lib/store";
import {
  cancelGoogleFlow,
  consumeGoogleFlow,
  signInGoogle,
} from "../../src/lib/server/auth";
import {
  acquireAnalysis,
  releaseAnalysis,
} from "../../src/lib/server/admission";
import { closeStorage, StoreError } from "../../src/lib/server/db";

// Credentials and synthetic session cookies arrive through the private child
// environment/stdin. Only the result fields used by the acceptance test leave it.
const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
try {
  let result: unknown;
  if (input.operation === "workspace") {
    const origin = process.env.GATELEAF_ORIGIN!;
    const response = await handleWorkspace(
      new Request(origin + "/api/workspace", {
        method: input.action ? "POST" : "GET",
        headers: {
          origin,
          cookie: input.cookie,
          "content-type": "application/json",
          "X-Gateleaf-User": encodeURIComponent(input.username),
        },
        body: input.action ? JSON.stringify(input.action) : undefined,
      }),
    );
    const data = await response.json();
    result = {
      status: response.status,
      signedIn: !!data.user,
      tripCount: data.trips?.length,
      version: data.trips?.[0]?.version,
      title: data.trips?.[0]?.title,
    };
  } else if (input.operation === "consume") {
    result = { consumed: await consumeGoogleFlow(input.flow) };
  } else if (input.operation === "cancel") {
    result = { cancelled: await cancelGoogleFlow(input.flow) };
  } else if (input.operation === "complete") {
    const signedIn = await signInGoogle(
      new Request(process.env.GATELEAF_ORIGIN!),
      input.issuer,
      input.subject,
      undefined,
      input.flow,
    );
    result = { completed: true, account: signedIn.user.id };
  } else if (input.operation === "admit") {
    result = { lease: await acquireAnalysis(input.account) };
  } else if (input.operation === "release") {
    await releaseAnalysis(input.lease);
    result = { released: true };
  } else throw new Error("Unsupported operation");
  console.log(JSON.stringify(result));
} catch (error) {
  if (error instanceof StoreError)
    console.log(JSON.stringify({ status: error.status }));
  else {
    console.log(
      JSON.stringify({
        failure: "hosted operation",
        code: (error as { code?: string })?.code ?? "unknown",
      }),
    );
    process.exitCode = 1;
  }
} finally {
  await closeStorage();
}
