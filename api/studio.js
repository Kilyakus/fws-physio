/** Shared studio building blocks, with no scene, renderer or event loop on import. */
export {createScopeExchange,createDisplayState} from '../src/app/studio/scopes/exchange.js';
export {createPhysioObjectTemplate,PHYSIO_OBJECT_TEMPLATE,mountPhysioObjectSelector} from '../src/app/studio/objects/object-selector.js';
export {PHYSIO_OBJECT_ICON_PATH,PHYSIO_STRUCTURE_ICON_PATH,PHYSIO_STRUCTURE_PANEL,collectObjectStructure,renderObjectStructure} from '../src/app/studio/objects/structure.js';
export {makePhysioObjectPortraits,makePropVisual,PROP_COLORS,PHYSIO_PROP_COLORS} from '../src/app/studio/objects/portraits.js';

// Bone groups are the framework's (identical code); re-exported for hosts that import from fws-physio/studio.
export {BONE_GROUP_COLORS,BONE_GROUP_LABELS,classifyBoneGroup,boneGroupColor,summarizeBoneGroups} from 'framework-preparatorio/scopes/viewport3d';
