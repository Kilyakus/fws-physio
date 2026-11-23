import test from 'node:test';import assert from 'node:assert/strict';
import {boneGroupColor,BONE_GROUP_COLORS} from '../api/studio.js';
test('bone markers follow anatomical naming conventions',()=>{
 for(const [name,group] of [['Head','head'],['Hips','body'],['LeftUpperArm','armLeft'],['RightHand','armRight'],['LeftUpperLeg','legLeft'],['RightFoot','legRight'],['DEF-upper_arm.L','armLeft'],['J_Bip_R_UpperArm','armRight'],['Unknown','other']])assert.equal(boneGroupColor(name),BONE_GROUP_COLORS[group],name);
});
