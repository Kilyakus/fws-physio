/** Shared studio building blocks, with no scene, renderer or event loop on import. */
export {createScopeExchange,createDisplayState} from '../src/studio/scopes/exchange.js';
export {createPhysioObjectTemplate,PHYSIO_OBJECT_TEMPLATE,mountPhysioObjectSelector} from '../src/studio/objects/object-selector.js';
export {PHYSIO_OBJECT_ICON_PATH,PHYSIO_STRUCTURE_ICON_PATH,PHYSIO_STRUCTURE_PANEL,collectObjectStructure,renderObjectStructure} from '../src/studio/objects/structure.js';
export {makePhysioObjectPortraits,makePropVisual,PROP_COLORS,PHYSIO_PROP_COLORS} from '../src/studio/objects/portraits.js';

export {BONE_GROUP_COLORS,BONE_GROUP_LABELS,classifyBoneGroup,boneGroupColor,summarizeBoneGroups} from '../src/studio/objects/bone-groups.js';
