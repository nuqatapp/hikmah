// Small helpers for the private key the website shares with the game backend.
import 'server-only';
import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';

// The key for this copy of the site. Test copies can have their own.
export function backendToken(){
  const preview=process.env.HIKMAH_PREVIEW_BACKEND_URL;
  return (preview?process.env.HIKMAH_PREVIEW_BACKEND_TOKEN||process.env.HIKMAH_BACKEND_TOKEN:process.env.HIKMAH_BACKEND_TOKEN)?.trim();
}
// Scrambles a value so it can be counted but not read back.
export function keyedDigest(key:string,domain:string,value:string){
  return createHmac('sha256',key).update(domain+'\0'+value).digest('hex');
}
// A scrambled label for the visitor's internet address, used only for the hourly limits.
export function clientKey(request:Request,token:string){
  // Netlify overwrites its connection-IP header at ingress. Never use caller-supplied X-Forwarded-For.
  const address=request.headers.get('x-nf-client-connection-ip')||'';
  return keyedDigest(token,'rate-limit',isIP(address)?address:'unknown');
}
