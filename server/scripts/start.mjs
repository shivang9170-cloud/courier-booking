// Starts the API with a bigger libuv thread pool: node scripts/start.mjs [node options…] src/server.js
//
// msnodesqlv8 (the SQL Server driver) runs every query on libuv's thread pool, 4 threads by default. Five saves at the
// same moment each held their transaction's locks while waiting for a thread to send the next statement, so they
// waited on one another until the 2-minute query timeout. The size is read from the environment the process starts
// with — setting it from inside the program, even first thing, is too late — so the server runs as a child process
// with UV_THREADPOOL_SIZE set (64 unless the environment already says otherwise).
import { spawn } from 'node:child_process';

const child = spawn(process.execPath, process.argv.slice(2), {
  stdio: 'inherit',
  env: { ...process.env, UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '64' },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
