
const LANGUAGE_IDS = Object.freeze({
  c: 103,
  cpp: 105,
  java: 91,
  javascript: 102,
  python: 113
});

const MAX_CODE_BYTES = 20 * 1024;
const MAX_INPUT_BYTES = 10 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_CONCURRENT_RUNS = 5;
const REQUEST_TIMEOUT_MS = 30000;

const activeUsers = new Set();

class CompilerError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function encode(value) {
  return Buffer.from(value, 'utf8').toString('base64');
}

function decode(value) {
  if (typeof value !== 'string') return '';

  const data = Buffer.from(value, 'base64');
  const truncated = data.length > MAX_OUTPUT_BYTES;

  return data.subarray(0, MAX_OUTPUT_BYTES).toString('utf8')
    + (truncated ? '\n[Output truncated]' : '');
}

async function readResponse(response) {
  if (!response.ok || !response.body) {
    throw new CompilerError(
      'Compiler service temporarily unavailable.',
      503
    );
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new CompilerError(
          'Compiler response exceeded the allowed size.',
          502
        );
      }

      chunks.push(Buffer.from(value));
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }

    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);

    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function runCompiler({
  userId,
  language,
  code,
  stdin = ''
}) {
  if (process.env.COMPILER_ENABLED !== 'true') {
    throw new CompilerError(
      'Online compiler is temporarily unavailable.',
      503
    );
  }

  if (!userId) {
    throw new CompilerError('Student login required.', 401);
  }

  if (
    typeof language !== 'string' ||
    !Object.hasOwn(LANGUAGE_IDS, language)
  ) {
    throw new CompilerError('Unsupported programming language.');
  }

  if (
    typeof code !== 'string' ||
    !code.trim() ||
    Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES
  ) {
    throw new CompilerError(
      'Source code must contain between 1 and 20480 bytes.'
    );
  }

  if (
    typeof stdin !== 'string' ||
    Buffer.byteLength(stdin, 'utf8') > MAX_INPUT_BYTES
  ) {
    throw new CompilerError('Standard input exceeds 10 KB.');
  }

  const userKey = String(userId);

  if (activeUsers.has(userKey)) {
    throw new CompilerError(
      'Your previous program is still running.',
      429
    );
  }

  if (activeUsers.size >= MAX_CONCURRENT_RUNS) {
    throw new CompilerError(
      'Compiler is busy. Please try again shortly.',
      429
    );
  }

  const configuredUrl = process.env.COMPILER_API_URL;

  if (!configuredUrl) {
    throw new CompilerError(
      'Compiler service is not configured.',
      503
    );
  }

  let baseUrl;

  try {
    const url = new URL(configuredUrl);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error('Invalid URL');
    }

    baseUrl = url.href.replace(/\/+$/, '');
  } catch {
    throw new CompilerError(
      'Compiler service configuration is invalid.',
      503
    );
  }

  activeUsers.add(userKey);

  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  try {
    const submission = await readResponse(
      await fetch(
        `${baseUrl}/submissions?base64_encoded=true&wait=false`,
        {
          method: 'POST',
          redirect: 'error',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            language_id: LANGUAGE_IDS[language],
            source_code: encode(code),
            stdin: encode(stdin),
            cpu_time_limit: 3,
            wall_time_limit: 10,
            memory_limit: 256000,
            stack_limit: 64000,
            max_processes_and_or_threads: 64,
            max_file_size: 64,
            number_of_runs: 1,
            enable_network: false,
            redirect_stderr_to_stdout: false
          })
        }
      )
    );

    const token = submission.token;

    if (
      typeof token !== 'string' ||
      !/^[a-zA-Z0-9-]{1,128}$/.test(token)
    ) {
      throw new CompilerError(
        'Invalid compiler service response.',
        502
      );
    }

    while (!signal.aborted) {
      await delay(1000, signal);

      const result = await readResponse(
        await fetch(
          `${baseUrl}/submissions/${encodeURIComponent(token)}`
          + '?base64_encoded=true',
          {
            signal,
            redirect: 'error',
            headers: { Accept: 'application/json' }
          }
        )
      );

      const statusId = result.status?.id;

      if (statusId === 1 || statusId === 2) {
        continue;
      }

      if (!Number.isInteger(statusId)) {
        throw new CompilerError(
          'Invalid execution status.',
          502
        );
      }

      const messages = {
        3: 'Execution successful.',
        4: 'Wrong answer.',
        5: 'Time limit exceeded.',
        6: 'Compilation error.',
        7: 'Runtime error: segmentation fault.',
        8: 'Runtime error: output limit exceeded.',
        9: 'Runtime error: floating-point exception.',
        10: 'Runtime error: aborted.',
        11: 'Runtime error: non-zero exit code.',
        12: 'Runtime error.',
        13: 'Compiler service internal error.',
        14: 'Execution format error.'
      };

      return {
        success: statusId === 3,
        status: statusId,
        stdout: decode(result.stdout),
        stderr: [
          decode(result.compile_output),
          decode(result.stderr)
        ].filter(Boolean).join('\n'),
        message: messages[statusId] || 'Execution failed.',
        time: result.time ?? null,
        memory: result.memory ?? null
      };
    }

    throw new CompilerError('Compiler request timed out.', 504);

  } catch (error) {
    if (signal.aborted) {
      throw new CompilerError(
        'Compiler request timed out. Please try again.',
        504
      );
    }

    if (error instanceof CompilerError) {
      throw error;
    }

    throw new CompilerError(
      'Compiler service temporarily unavailable.',
      503
    );

  } finally {
    activeUsers.delete(userKey);
  }
}
