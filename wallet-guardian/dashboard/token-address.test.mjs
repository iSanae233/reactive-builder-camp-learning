import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tokensFor,tokenByAddress } from './tokens.mjs';
import { makeProfile, addProfile, emptyState, restoreState } from './personal.mjs';
import { readTokenDecimals } from './chain-reader.mjs';
import { parseAddressRows,spreadsheetRows,mergeAddresses } from './address-list.mjs';
const XLSX=createRequire(import.meta.url)('./vendor/xlsx.mini.min.js');
const a='0x0000000000000000000000000000000000000011',b='0x0000000000000000000000000000000000000022';
test('token presets bind addresses to a single network and use exact decimals',()=>{
  assert.deepEqual(tokensFor(1).map(t=>[t.symbol,t.decimals]),[['WETH',18],['WBTC',8],['USDC',6],['USDT',6],['DAI',18]]);
  const usdc=tokensFor(1).find(t=>t.symbol==='USDC');
  assert.equal(tokenByAddress(11155111,usdc.address),undefined);
  assert.equal(tokenByAddress(1,usdc.address.toUpperCase()).decimals,6);
  assert.ok(tokensFor(11155111).some(t=>t.symbol==='CAMP'));
});
test('custom token precision is read from selected chain and invalid values are rejected',async()=>{
  const methods=[];
  const read=async(method,params)=>{methods.push(method);if(method==='eth_chainId')return '0x1';assert.equal(params[0].to,a);assert.equal(params[0].data,'0x313ce567');return '0x'+'6'.padStart(64,'0');};
  assert.equal(await readTokenDecimals(1,a,'production',read),6);
  assert.deepEqual(methods,['eth_chainId','eth_call']);
  await assert.rejects(readTokenDecimals(1,a,'development',read),/environment/);
  await assert.rejects(readTokenDecimals(1,a,'production',async m=>m==='eth_chainId'?'0x1':'0x'),/supported decimals/);
});
test('address import validates, deduplicates and ignores unrelated spreadsheet columns',()=>{
  const result=parseAddressRows([['name','address'],['Alice',a],['Repeat',a.toUpperCase().replace(/^0X/,'0x')],['invalid','bad'],['Bob',b]]);
  assert.deepEqual(result,{addresses:[a,b],invalid:1,duplicates:1});
  assert.deepEqual(mergeAddresses([a],[a,b]),[a,b]);
  assert.throws(()=>parseAddressRows([['wallet','spender'],[a,b]]),/one address column/);
  assert.throws(()=>parseAddressRows([[a,b]]),/one address column/);
});
test('SheetJS can read UTF-8 CSV and XLSX, ignoring formula cells',()=>{
  const csv=XLSX.read('address,label\n'+a+',one\n'+b+',two\n',{type:'string',raw:true,cellFormula:true,sheets:0});
  assert.deepEqual(parseAddressRows(spreadsheetRows(csv,XLSX)).addresses,[a,b]);
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([['address'],[a],[b]]);
  sheet.A3={t:'s',v:b,f:'"'+b+'"'};
  XLSX.utils.book_append_sheet(book,sheet,'addresses');
  const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'});
  const decoded=XLSX.read(bytes,{type:'array',raw:true,cellFormula:true,sheets:0});
  assert.deepEqual(parseAddressRows(spreadsheetRows(decoded,XLSX)).addresses,[a]);
});

test('custom token display name persists while invalid names are rejected',()=>{
  const input={name:'Wallet',chainId:1,address:a,token:b,tokenName:'My custom token',decimals:6,allowanceLimit:'1'};
  const p=makeProfile(input);
  assert.equal(restoreState(addProfile(emptyState(),p)).profiles.get(p.id).tokenName,'My custom token');
  assert.throws(()=>makeProfile({...input,tokenName:'x'.repeat(41)}),/token name/);
});
