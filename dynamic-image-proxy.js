function dynamicImageProxyScript(baseUrl) {
  const encodedBase = JSON.stringify(baseUrl).replace(/[<>&]/g, character => ({
    "<": "\\u003c",
    ">": "\\u003e",
    "&": "\\u0026"
  }[character]));

  return `(function(){const base=new URL(${encodedBase},location.href);` +
    `function proxy(value){if(!value)return value;value=String(value).trim();` +
    `if(/^(?:data:|blob:|#)/i.test(value)||/^\\/(?:media|resource)\\?url=/.test(value))return value;` +
    `try{const url=new URL(value,base);if(url.protocol!=="http:"&&url.protocol!=="https:")return value;` +
    `return "/media?url="+encodeURIComponent(url.href)}catch{return value}}` +
    `function proxySet(value){if(!value||/(?:^|,)\\s*data:/i.test(value))return value;` +
    `return value.split(",").map(part=>{const match=part.trim().match(/^(\\S+)(\\s+.*)?$/);` +
    `return match?proxy(match[1])+(match[2]||""):part}).join(", ")}` +
    `function rewrite(element){if(!element||!element.matches("img,source"))return;` +
    `for(const name of ["src","srcset"]){const value=element.getAttribute(name);if(!value)continue;` +
    `const next=name==="src"?proxy(value):proxySet(value);if(next!==value)element.setAttribute(name,next)}}` +
    `function scan(node){if(!node)return;if(node.nodeType===1)rewrite(node);` +
    `if(node.querySelectorAll)node.querySelectorAll("img,source").forEach(rewrite)}` +
    `scan(document.documentElement);new MutationObserver(records=>{for(const record of records){` +
    `if(record.type==="attributes")rewrite(record.target);else record.addedNodes.forEach(scan)}})` +
    `.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["src","srcset"]})})();`;
}

module.exports = { dynamicImageProxyScript };
