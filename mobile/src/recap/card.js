// Draws the shareable recap card straight onto a canvas in the app's own palette and fonts (Barlow, flat, no
// external assets). Colours are read from the live theme tokens; the plain named fallbacks only apply where no theme is loaded.
export const CARD_W=1080,CARD_H=1350;
const FALLBACK={'--bg':'black','--surface-raised-2':'black','--text':'white','--text-2':'silver','--text-3':'gray','--accent':'seagreen','--line':'gray'};
export function themeColors(root=globalThis.document?.documentElement){
  const style=root&&globalThis.getComputedStyle?globalThis.getComputedStyle(root):null;
  return Object.fromEntries(Object.entries(FALLBACK).map(([k,v])=>[k,style?.getPropertyValue(k).trim()||v]));
}
export function drawRecapCard(ctx,model,colors=themeColors()){
  const pad=84,heading="'Barlow Condensed', 'Barlow', sans-serif",body="'Barlow', sans-serif";
  ctx.fillStyle=colors['--bg'];ctx.fillRect(0,0,CARD_W,CARD_H);
  ctx.textBaseline='alphabetic';ctx.textAlign='left';
  ctx.fillStyle=colors['--text-2'];ctx.font=`600 40px ${body}`;ctx.fillText('Territory',pad,pad+40);
  ctx.textAlign='right';ctx.fillText(model.period,CARD_W-pad,pad+40);ctx.textAlign='left';
  ctx.fillStyle=colors['--text'];ctx.font=`700 84px ${heading}`;ctx.fillText(model.title,pad,230);
  ctx.fillStyle=colors['--accent'];ctx.font=`700 360px ${heading}`;ctx.fillText(model.hero.value,pad-8,610);
  ctx.fillStyle=colors['--text-2'];ctx.font=`600 52px ${body}`;ctx.fillText(model.hero.label,pad,690);
  const colW=(CARD_W-pad*2)/2,top=790,rowH=160;
  model.stats.forEach((s,i)=>{
    const x=pad+(i%2)*colW,y=top+Math.floor(i/2)*rowH;
    ctx.fillStyle=colors['--line'];ctx.fillRect(x,y-20,colW-40,2);
    ctx.fillStyle=colors['--text-3'];ctx.font=`600 32px ${body}`;ctx.fillText(s.label,x,y+26);
    ctx.fillStyle=colors['--text'];ctx.font=`700 64px ${heading}`;ctx.fillText(s.value,x,y+96);
  });
  return ctx;
}
export async function renderRecapPng(model,{document:doc=globalThis.document,colors}={}){
  await doc.fonts?.load?.("700 64px 'Barlow Condensed'");await doc.fonts?.load?.("600 32px 'Barlow'");
  const canvas=doc.createElement('canvas');canvas.width=CARD_W;canvas.height=CARD_H;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('CANVAS_UNAVAILABLE');
  drawRecapCard(ctx,model,colors);
  const url=canvas.toDataURL('image/png');
  return url.slice(url.indexOf(',')+1);
}
