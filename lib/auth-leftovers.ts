// Some hosts copy the old query string onto a redirect whose address has none.
// After sign-in that can leave "?code=...&next=/" or "?error=callback" on the
// home page. These are the sign-in leftovers that mean nothing on "/".
export const authLeftoverKeys=['code','next','error','error_code','error_description','token_hash','type'] as const;

// Returns the home address without sign-in leftovers, or null when there is nothing to clean.
// Other query values (such as lang) are kept.
export function cleanHomeAddress(href:string):string|null{
 const url=new URL(href);
 if(url.pathname!=='/')return null;
 let changed=false;
 for(const key of authLeftoverKeys)if(url.searchParams.has(key)){url.searchParams.delete(key);changed=true}
 return changed?url.pathname+url.search+url.hash:null;
}
