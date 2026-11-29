import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { parseRecoverArgs } from "./cli-args"

describe("recover CLI argument parsing", () => {
  it("parses help and empty invocation", () => {
    assert.deepEqual(parseRecoverArgs([]), {
      ok: true,
      command: { kind: "help" },
    })
    assert.deepEqual(parseRecoverArgs(["--help"]), {
      ok: true,
      command: { kind: "help" },
    })
  })

  it("parses enable-local-auth and rejects stray arguments", () => {
    assert.deepEqual(parseRecoverArgs(["enable-local-auth"]), {
      ok: true,
      command: { kind: "enable-local-auth" },
    })
    assert.equal(parseRecoverArgs(["enable-local-auth", "extra"]).ok, false)
  })

  it("parses promote-admin and create-link with a username", () => {
    assert.deepEqual(parseRecoverArgs(["promote-admin", "alice"]), {
      ok: true,
      command: { kind: "promote-admin", username: "alice" },
    })
    assert.deepEqual(parseRecoverArgs(["create-link", "bob"]), {
      ok: true,
      command: { kind: "create-link", username: "bob" },
    })
    assert.equal(parseRecoverArgs(["promote-admin"]).ok, false)
    assert.equal(parseRecoverArgs(["create-link"]).ok, false)
    assert.equal(parseRecoverArgs(["create-link", "bob", "extra"]).ok, false)
  })

  it("parses reset-password with optional --password forms", () => {
    assert.deepEqual(parseRecoverArgs(["reset-password", "alice"]), {
      ok: true,
      command: {
        kind: "reset-password",
        username: "alice",
        password: undefined,
      },
    })
    assert.deepEqual(
      parseRecoverArgs(["reset-password", "alice", "--password", "secret1234"]),
      {
        ok: true,
        command: {
          kind: "reset-password",
          username: "alice",
          password: "secret1234",
        },
      },
    )
    assert.deepEqual(
      parseRecoverArgs(["reset-password", "--password=secret1234", "alice"]),
      {
        ok: true,
        command: {
          kind: "reset-password",
          username: "alice",
          password: "secret1234",
        },
      },
    )
    assert.equal(parseRecoverArgs(["reset-password"]).ok, false)
    assert.equal(
      parseRecoverArgs(["reset-password", "alice", "--password"]).ok,
      false,
    )
    assert.equal(
      parseRecoverArgs(["reset-password", "alice", "--unknown"]).ok,
      false,
    )
  })

  it("rejects unknown subcommands", () => {
    assert.equal(parseRecoverArgs(["nuke"]).ok, false)
  })
})
