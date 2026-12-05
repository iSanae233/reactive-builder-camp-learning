// Local-only workbook parsing, isolated from the page. No sheet data is uploaded.
importScripts('./vendor/xlsx.mini.min.js');
self.onmessage=async ({data})=>{
  try{
    const {parseAddressRows,spreadsheetRows,MAX_FILE_BYTES}=await import('./address-list.mjs');
    if(!(data.bytes instanceof ArrayBuffer)||data.bytes.byteLength>MAX_FILE_BYTES) throw new Error('File too large (1 MB maximum)');
    const csv=data.extension==='csv';
    const buffer=csv?new TextDecoder('utf-8',{fatal:true}).decode(data.bytes):data.bytes;
    const workbook=XLSX.read(buffer,{type:csv?'string':'array',raw:true,cellFormula:true,sheetRows:1002,sheets:0});
    self.postMessage({ok:true,result:parseAddressRows(spreadsheetRows(workbook,XLSX))});
  }catch(error){self.postMessage({ok:false,error:error.message});}
};
