/** Preserve the full head-local affine frame, including non-TRS shear. */
export function setHairAttachmentFrame(attachment, frame) {
  attachment.matrixAutoUpdate = false;
  attachment.matrix.copy(frame);
  attachment.matrixWorldNeedsUpdate = true;
  attachment.updateWorldMatrix(true, true);
}
