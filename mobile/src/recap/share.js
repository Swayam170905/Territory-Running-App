import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
const folder='territory-recap';
// Android: write the PNG to the cache, share the file URI, then delete it. Elsewhere: Web Share with a File, else text.
export async function shareRecap({base64,text},{platform=Capacitor.getPlatform(),files=Filesystem,share=Share,nav=globalThis.navigator}={}){
  try{
    if(platform==='android'){
      await files.mkdir({path:folder,directory:Directory.Cache,recursive:true}).catch(e=>{if(!/exist/i.test(e?.message||''))throw e;});
      const path=`${folder}/recap-${crypto.randomUUID()}.png`;
      await files.writeFile({path,directory:Directory.Cache,data:base64});
      try{const {uri}=await files.getUri({path,directory:Directory.Cache});await share.share({title:'My Territory recap',text,dialogTitle:'Share recap',files:[uri]});}
      finally{await files.deleteFile({path,directory:Directory.Cache}).catch(()=>{});}
      return true;
    }
    if(typeof nav?.share!=='function')throw new Error('SHARE_UNAVAILABLE');
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),file=new File([bytes],'territory-recap.png',{type:'image/png'});
    if(nav.canShare?.({files:[file]}))await nav.share({title:'My Territory recap',text,files:[file]});else await nav.share({title:'My Territory recap',text});
    return true;
  }catch(error){if(/cancel|abort/i.test(`${error?.name} ${error?.message}`))return false;throw error;}
}
