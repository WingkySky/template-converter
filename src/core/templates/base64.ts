// 跨平台 base64 编解码（2026-11-26 修复）
// 浏览器没有 Node 的 Buffer 全局；btoa/atob 在浏览器和 Node 16+ 均可用。
// 模板底版编解码必须走这里，禁止直接引用 Buffer。

/** ArrayBuffer → base64；分块转换避免大模板 spread 造成栈溢出 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** base64 → ArrayBuffer；非法 base64 由 atob 抛出，调用方决定如何提示 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
