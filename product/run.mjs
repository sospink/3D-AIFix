import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('./web/', import.meta.url));
const [action = 'start', host, port = '22'] = process.argv.slice(2);
const commands = {
  setup: ['install', '--frozen-lockfile'],
  start: ['dev'],
  build: ['build'],
  test: ['test'],
  check: ['lint'],
};
function run(executable, args) {
  if (action !== 'connect' && !existsSync(cwd)) {
    console.error('缺少 product/web，请完整解压产品目录后运行。');
    process.exit(1);
  }
  const result = spawnSync(executable, args, { cwd: action === 'connect' ? undefined : cwd, stdio: 'inherit' });
  if (result.error) {
    console.error(`无法启动 ${executable}，请核对本机安装和 PATH。`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}
if (action === 'connect') {
  if (!host || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)
      || !/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) {
    console.error('用法：node run.mjs connect 后端系统用户@后端地址 [SSH端口]');
    process.exit(2);
  }
  console.log('维持此终端：从后端转入 API、Harness，向后端回送网页。Ctrl+C 断开。');
  run('ssh', ['-NT', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=20', '-p', port,
    '-L', '127.0.0.1:8080:127.0.0.1:8080', '-L', '127.0.0.1:8091:127.0.0.1:8091',
    '-R', '127.0.0.1:3000:127.0.0.1:3000', host]);
}
if (!Object.hasOwn(commands, action)) {
  console.error('用法：node run.mjs setup|start|check|test|build|connect');
  process.exit(2);
}
const args = commands[action];
if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'pnpm', ...args]);
run('pnpm', args);
