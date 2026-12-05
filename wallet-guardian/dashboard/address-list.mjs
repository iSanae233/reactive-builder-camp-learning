import { normalizeAddress } from './model.mjs';
export const MAX_ADDRESSES = 200;
export const MAX_FILE_BYTES = 1024*1024;
const HEADER = /^(address|recipient(?: address)?|spender(?: address)?|wallet(?: address)?|地址|收款地址|授权地址)$/i;
const clean = value => typeof value==='string'?value.trim():'';

export function parseAddressRows(rows) {
  if (!Array.isArray(rows) || rows.length>1001) throw new Error('Use at most 1,000 spreadsheet rows');
  const nonempty=rows.filter(row=>Array.isArray(row)&&row.some(v=>clean(v)));
  if (!nonempty.length) throw new Error('No address rows found');
  const first=nonempty[0];
  const headers=first.map((v,i)=>HEADER.test(clean(v))?i:-1).filter(i=>i>=0);
  if(headers.length>1) throw new Error('Use one address column only');
  const hasHeader=headers.length===1;
  if(!hasHeader && nonempty.some(row=>row.slice(1).some(v=>clean(v)))) {
    throw new Error('Use one address column or an explicit address header');
  }
  const col=hasHeader?headers[0]:0;
  const values=nonempty.slice(hasHeader?1:0);
  const addresses=new Set();
  let invalid=0, duplicates=0;
  for(const row of values){
    try{
      const normalized=normalizeAddress(clean(row[col]));
      if(addresses.has(normalized)) duplicates++;
      else addresses.add(normalized);
    }catch{invalid++;}
  }
  if(!addresses.size) throw new Error('No valid EVM addresses found');
  if(addresses.size>MAX_ADDRESSES) throw new Error('Use at most 200 distinct addresses');
  return {addresses:[...addresses],invalid,duplicates};
}

export function mergeAddresses(existing,incoming) {
  const normalized=[...new Set([...existing,...incoming].map(normalizeAddress))];
  if(normalized.length>MAX_ADDRESSES)throw new Error('The address list is limited to 200 entries');
  return normalized;
}

// Read the first worksheet only, as cell strings. Cached values from formulas are not trusted.
export function spreadsheetRows(book,XLSX) {
  const sheet=book.Sheets[book.SheetNames[0]];
  if(!sheet || !sheet['!ref']) throw new Error('The first sheet is empty');
  const range=XLSX.utils.decode_range(sheet['!fullref']??sheet['!ref']);
  if(range.e.r-range.s.r>1000 || range.e.c-range.s.c>31) throw new Error('Use at most 1,000 data rows and 32 columns');
  const rows=[];
  for(let r=range.s.r;r<=range.e.r;r++) {
    const row=[];
    for(let c=range.s.c;c<=range.e.c;c++) {
      const cell=sheet[XLSX.utils.encode_cell({r,c})];
      row.push(cell && !cell.f && typeof cell.v==='string'?cell.v:'');
    }
    rows.push(row);
  }
  return rows;
}
