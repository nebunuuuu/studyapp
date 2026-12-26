"use strict";

// Translate category references only. Never copy grades, IDs or arbitrary data.
const grading=require("./grading-engine");
function remapGradingPolicy(raw,source,target){
  if(source.length!==target.length)throw new Error("Category mapping length mismatch");
  const map=new Map();
  const nextIds=new Set();
  for(let i=0;i<source.length;i++){
    const from=source[i].id,to=target[i].id;
    if(typeof from!=="string" || !from || map.has(from) || typeof to!=="string" || !to || nextIds.has(to))
      throw new Error("Invalid category mapping");
    map.set(from,to);nextIds.add(to);
  }
  const policy=grading.normalizePolicy(raw,source);
  if(policy===null)return null;
  grading.checkCategoryWeights(source,policy);
  const remapped=grading.normalizePolicy({
    ...policy,
    minimums:policy.minimums.map(m=>({categoryId:map.get(m.categoryId),minPercent:m.minPercent})),
    bonus:{categoryIds:policy.bonus.categoryIds.map(id=>map.get(id)),maxExtra:policy.bonus.maxExtra}
  },target);
  grading.checkCategoryWeights(target,remapped);
  return remapped;
}
module.exports={remapGradingPolicy};
