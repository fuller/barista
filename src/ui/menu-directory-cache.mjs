import {validateMenuDirectory,menuDirectoryEtag} from '../catalog/menu-directory.mjs';
import bundledDirectory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
class MenuHTTPError extends Error {
 constructor(status){super(`Menu could not be loaded (${status}).`);this.status=status;}
}
export class MenuDirectoryVersionError extends Error {
 constructor(){super('A different menu version is available. Reload to use it.');this.name='MenuDirectoryVersionError';}
}
function pinnedDirectory(directory){
 if(directory.version!==bundledDirectory.version)throw new MenuDirectoryVersionError();
 return directory;
}
export async function fetchMenuDirectory({signal,fetchImpl=fetch,cached,trustedCache=false}={}){
 const etag=cached&&menuDirectoryEtag(cached);
 const response=await fetchImpl('/api/menu-directory',{signal,headers:{Accept:'application/json',...(etag?{'If-None-Match':etag}:{})}});
 if(response.status===304){signal?.throwIfAborted();if(!cached||response.headers.get('ETag')!==etag)throw new Error('Invalid menu directory');return pinnedDirectory(trustedCache?cached:validateMenuDirectory(cached));}
 if(!response.ok)throw new MenuHTTPError(response.status);
 const directory=await response.json();
 signal?.throwIfAborted();
 return pinnedDirectory(validateMenuDirectory(directory));
}
export const menuDirectoryQueryOptions=(fetchImpl=fetch)=>({
 queryKey:['menu-directory',1,'US','en-US'],
 queryFn:({signal,queryKey,client})=>fetchMenuDirectory({signal,fetchImpl,cached:client.getQueryData(queryKey),trustedCache:true}),
 staleTime:300000,gcTime:86400000,refetchOnWindowFocus:false,
 retry:(count,error)=>count<1&&(error instanceof TypeError||error instanceof MenuHTTPError&&error.status>=500&&error.status<600),
});
