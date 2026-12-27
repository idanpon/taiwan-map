// A private Wi-Fi preview can run over HTTP, where Web Crypto exposes getRandomValues.
export function newRequestId(){
 if(globalThis.crypto.randomUUID)return globalThis.crypto.randomUUID();
 const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
 bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export async function fileHash(buffer){
 let digest;
 if(globalThis.crypto.subtle)digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
 else{
  const {calculateSHA256}=await import('./vendor/pdfjs-sha256.js');
  digest=calculateSHA256(new Uint8Array(buffer),0,buffer.byteLength);
 }
 return Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
}
