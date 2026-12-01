// Tijdens een deploy draaien de oude en de nieuwe server even naast elkaar. Komt
// de pagina van de nieuwe en een stylesheet of script van de oude, dan bestaat dat
// bestand daar niet en zie je een kale pagina zonder opmaak. Dit stukje staat
// bovenin elke pagina: laadt een stylesheet of script van de app niet, dan laadt
// de pagina zichzelf opnieuw (hoogstens zes keer, steeds iets later).

export const ASSET_GUARD = `(function(){
var K="ohmydaw-asset-retry";
function get(){try{return +(sessionStorage.getItem(K)||0)}catch(e){return 9}}
function set(n){try{n?sessionStorage.setItem(K,String(n)):sessionStorage.removeItem(K)}catch(e){}}
var busy=false;
function retry(){if(busy)return;var n=get();if(n>=6)return;busy=true;set(n+1);setTimeout(function(){location.reload()},800+n*700)}
addEventListener("error",function(e){var t=e.target;if(!t||!t.tagName)return;
if(t.tagName==="LINK"&&t.rel==="stylesheet")retry();
else if(t.tagName==="SCRIPT"&&(t.src||"").indexOf("/_next/")>=0)retry();},true);
addEventListener("load",function(){var bad=false;
[].forEach.call(document.querySelectorAll('link[rel="stylesheet"]'),function(l){if(!l.sheet)bad=true});
if(bad)retry();else if(!busy)set(0);});
})();`;
