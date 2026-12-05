// Only user-selected private Telegram chats. No inbound command execution or wallet access.
export function validateBotToken(token){
  if(typeof token!=='string'||!/^\d{5,20}:[A-Za-z0-9_-]{10,100}$/.test(token))throw Error('Set a valid TELEGRAM_BOT_TOKEN locally');
  return token;
}
export function validateChatId(chatId){
  if(typeof chatId!=='string'||! /^[1-9]\d{0,15}$/.test(chatId))throw Error('Set TELEGRAM_CHAT_ID to the numeric private chat ID');
  return chatId;
}
async function api(token,method,body,fetcher){
  validateBotToken(token);
  if(!['sendMessage','getUpdates'].includes(method))throw Error('Unsupported Telegram method');
  try{
    const response=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)
    });
    if(!response.ok)throw Error('api');
    const data=await response.json();
    if(data?.ok!==true||!Object.hasOwn(data,'result'))throw Error('api');
    return data.result;
  }catch{
    // Never include a URL, server response or exception that could disclose a bot token.
    throw Error('Telegram API request unavailable or rejected');
  }
}
export function telegramSender(token,chatId,fetcher=fetch){
  validateBotToken(token);validateChatId(chatId);
  return async text=>{
    if(typeof text!=='string'||text.length<1||text.length>3500)throw Error('Notification text outside allowed size');
    const message=await api(token,'sendMessage',{chat_id:chatId,text,link_preview_options:{is_disabled:true}},fetcher);
    if(!Number.isSafeInteger(message?.message_id)||String(message.chat?.id)!==chatId||message.chat?.type!=='private')throw Error('Telegram delivery result unavailable');
  };
}
export async function discoverPrivateChats(token,fetcher=fetch){
  const updates=await api(token,'getUpdates',{limit:20,timeout:0,allowed_updates:['message']},fetcher);
  if(!Array.isArray(updates))throw Error('Telegram updates unavailable');
  return [...new Set(updates.flatMap(u=>{
    const chat=u?.message?.chat;
    return chat?.type==='private'&&Number.isSafeInteger(chat.id)&&chat.id>0?[String(chat.id)]:[];
  }))];
}
