import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MAX_COMMAND_LENGTH = 500
const MAX_OUTPUT_BYTES = 1024 * 1024
const EXECUTION_TIMEOUT_MS = 15000
const FORBIDDEN_TOKENS = ['&&', '||', '|', ';', '`', '$(', '<', '>', '\n', '\r']

/**
 * The CLI runs on the dashboard host, so anything that reads or writes local files,
 * runs other programs or manages local config is refused. Names include the CLI's aliases.
 */
const BLOCKED_COMMANDS = new Map([
  ['reply', 'runs local programs (--command)'],
  ['context', 'manages local configuration'], ['ctx', 'manages local configuration'],
  ['auth', 'manages local keys and configuration'],
  ['audit', 'reads and writes local archive files'],
  ['schema', 'reads local files'],
  ['bench', 'can overload the server and writes local files'],
])
const BLOCKED_SUBCOMMANDS = {
  stream: ['backup', 'restore'],
  account: ['backup', 'restore'],
  object: ['get', 'put'],
  server: ['run', 'generate', 'gen'],
}
const COMMAND_ALIASES = { s: 'stream', st: 'stream', str: 'stream', a: 'account', obj: 'object', srv: 'server' }
/** Flags that name local files or programs. Connection credentials come from the selected connection. */
const BLOCKED_FLAGS = [
  '--creds', '--nkey', '--tlscert', '--tlskey', '--tlsca', '--context',
  '--config', '--output', '--dump', '--csv', '--command',
]
const BLOCKED_SHORT_FLAGS = ['-o', '-O']

/** Returns an error message when the parsed args are not allowed, otherwise null. */
function checkCommandPolicy(args) {
  for (const a of args) {
    // kingpin expands "@path" into the contents of that file
    if (a.startsWith('@')) return 'Arguments starting with "@" (read from a file) are not allowed.'
    const flag = BLOCKED_FLAGS.find((f) => a === f || a.startsWith(`${f}=`))
    if (flag) return `The ${flag} flag is not allowed in the dashboard CLI.`
    const short = BLOCKED_SHORT_FLAGS.find((f) => a.startsWith(f) && !a.startsWith('--'))
    if (short) return `The ${short} flag is not allowed in the dashboard CLI.`
  }
  const positional = args.filter((a) => !a.startsWith('-'))
  const [top, sub] = positional
  if (top && BLOCKED_COMMANDS.has(top)) return `"nats ${top}" is not allowed in the dashboard CLI: it ${BLOCKED_COMMANDS.get(top)}.`
  const canonical = COMMAND_ALIASES[top] || top
  if (sub && BLOCKED_SUBCOMMANDS[canonical]?.includes(sub)) {
    return `"nats ${canonical} ${sub}" is not allowed in the dashboard CLI: it reads or writes local files.`
  }
  return null
}

/** Env vars the CLI must not inherit: dashboard and NATS credentials, alert store settings. */
const SCRUBBED_ENV = /^(NATS_|DASHBOARD_|NOTIFY_|SECURE_COOKIES$)/
let sandboxDir = null

function sandbox() {
  sandboxDir ||= mkdtempSync(join(tmpdir(), 'nats-dashboard-cli-'))
  return sandboxDir
}

function cliEnv(extra = {}) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (!SCRUBBED_ENV.test(k)) env[k] = v
  // Empty HOME / XDG dirs so the CLI cannot read or change saved NATS contexts.
  const dir = sandbox()
  return { ...env, HOME: dir, XDG_CONFIG_HOME: dir, XDG_DATA_HOME: dir, USERPROFILE: dir, ...extra }
}

function parseArguments(input) {
  const args = []
  let current = ''
  let quote = null
  let escaped = false

  for (const ch of input) {
    if (escaped) {
      current += ch
      escaped = false
      continue
    }

    if (ch === '\\') {
      escaped = true
      continue
    }

    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current)
        current = ''
      }
      continue
    }

    current += ch
  }

  if (escaped) throw new Error('Command cannot end with a trailing escape character.')
  if (quote) throw new Error('Unclosed quote in command.')
  if (current.length > 0) args.push(current)

  return args
}

export function validateAndParseNatsCommand(rawCommand) {
  if (typeof rawCommand !== 'string') return { valid: false, error: 'Command must be a string.' }
  const command = rawCommand.trim()

  if (!command) return { valid: false, error: 'Command is required.' }
  if (command.length > MAX_COMMAND_LENGTH) {
    return { valid: false, error: `Command is too long (max ${MAX_COMMAND_LENGTH} chars).` }
  }

  for (const token of FORBIDDEN_TOKENS) {
    if (command.includes(token)) {
      return { valid: false, error: `Unsupported operator detected: ${token}` }
    }
  }

  let parts
  try {
    parts = parseArguments(command)
  } catch (err) {
    return { valid: false, error: err.message || 'Invalid command syntax.' }
  }

  if (parts.length === 0) return { valid: false, error: 'Command is required.' }
  if (parts[0] !== 'nats') return { valid: false, error: 'Only commands starting with "nats" are allowed.' }

  const args = parts.slice(1)

  const policyError = checkCommandPolicy(args)
  if (policyError) return { valid: false, error: policyError }

  const needsStreamForConsumerCommand =
    args[0] === 'consumer' &&
    ['ls', 'info', 'rm', 'edit', 'next'].includes(args[1])

  if (needsStreamForConsumerCommand) {
    const positional = args.slice(2).find((token) => token && !token.startsWith('-'))
    if (!positional) {
      return {
        valid: false,
        error: 'This command needs a stream name in non-interactive mode. Example: nats consumer ls <STREAM_NAME>',
      }
    }
  }

  return { valid: true, args }
}

export function runNatsCommand(args, options = {}) {
  return new Promise((resolve) => {
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : EXECUTION_TIMEOUT_MS
    const env = cliEnv(options.env)
    const startedAt = Date.now()
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let stdoutTruncated = false
    let stderrTruncated = false

    const child = spawn('nats', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      cwd: sandbox(),
      env,
    })

    const appendChunk = (value, chunk, setTruncated) => {
      if (value.length >= MAX_OUTPUT_BYTES) {
        setTruncated(true)
        return value
      }
      const text = chunk.toString()
      const remaining = MAX_OUTPUT_BYTES - value.length
      if (text.length > remaining) {
        setTruncated(true)
        return value + text.slice(0, remaining)
      }
      return value + text
    }

    child.stdout.on('data', (chunk) => {
      stdout = appendChunk(stdout, chunk, (flag) => { stdoutTruncated = flag })
    })

    child.stderr.on('data', (chunk) => {
      stderr = appendChunk(stderr, chunk, (flag) => { stderrTruncated = flag })
    })

    child.on('error', (err) => {
      const durationMs = Date.now() - startedAt
      resolve({
        ok: false,
        exitCode: null,
        stdout,
        stderr: `${stderr}${stderr ? '\n' : ''}${err.message || 'Failed to run command.'}`,
        durationMs,
      })
    })

    const timeoutId = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    child.on('close', (code) => {
      clearTimeout(timeoutId)
      const durationMs = Date.now() - startedAt
      let finalStderr = stderr

      if (timedOut) {
        finalStderr = `${finalStderr}${finalStderr ? '\n' : ''}Command timed out after ${timeoutMs}ms.`
      }
      if (stdoutTruncated) stdout = `${stdout}\n[stdout truncated]`
      if (stderrTruncated) finalStderr = `${finalStderr}${finalStderr ? '\n' : ''}[stderr truncated]`

      resolve({
        ok: !timedOut && code === 0,
        exitCode: code,
        stdout,
        stderr: finalStderr,
        durationMs,
      })
    })
  })
}
