// 浏览器验收脚本共用：找本机的 Chrome / Edge / Chromium。
// 顺序：环境变量 VEIN_CHROME（填可执行文件的完整路径）→ Windows → macOS → Linux 的常见安装位置。
import { existsSync } from 'node:fs';

const CANDIDATES = [
  // Windows
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  // macOS
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  // Linux
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/microsoft-edge',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
];

export function findChrome() {
  const fromEnv = process.env.VEIN_CHROME;
  if (fromEnv) {
    if (!existsSync(fromEnv)) throw new Error(`VEIN_CHROME 指向的文件不存在：${fromEnv}`);
    return fromEnv;
  }
  const found = CANDIDATES.find((p) => existsSync(p));
  if (!found) throw new Error('No Chromium browser found（可用环境变量 VEIN_CHROME 指定浏览器路径）');
  return found;
}
