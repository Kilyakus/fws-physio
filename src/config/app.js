// Данные раскладки студии Physio (чистые данные, без логики).
const tab=id=>({type:'tab-area',widgets:[id],currentIndex:0});
export const defaultLayouts=Object.freeze({
 wide:{type:'split-area',orientation:'horizontal',sizes:[.65,.35],children:[tab('viewport'),{type:'split-area',orientation:'vertical',sizes:[.38,.62],children:[{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','objects','control'],currentIndex:0}]}]},
 medium:{type:'split-area',orientation:'horizontal',sizes:[.57,.43],children:[tab('viewport'),{type:'split-area',orientation:'vertical',sizes:[.42,.58],children:[{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','objects','control'],currentIndex:0}]}]},
 compact:{type:'split-area',orientation:'vertical',sizes:[.48,.25,.27],children:[tab('viewport'),{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','objects','control'],currentIndex:0}]},
});
export const layoutMode=width=>width<680?'compact':width<1020?'medium':'wide';
export const placements=Object.freeze({structure:{ref:'viewport',mode:'split-right'},physics:{ref:'structure',mode:'split-bottom'},objects:{ref:'physics',mode:'tab-after'},control:{ref:'objects',mode:'tab-after'}});
