import licenseNotices from '../../../THIRD_PARTY_NOTICES.txt?raw';

/** Modal «Лицензии и ограничения» (Справка). Built on first use, removed on dispose. */
export function createLicenseDialog(text = licenseNotices) {
  let dialog = null;
  function build() {
    dialog = document.createElement('dialog');dialog.className = 'license-dialog';
    const head = document.createElement('div');head.className = 'license-dialog-head';
    const title = document.createElement('strong');title.textContent = 'Лицензии и ограничения';
    const close = document.createElement('button');close.type = 'button';close.textContent = 'Закрыть';
    close.onclick = () => dialog.close();
    head.append(title, close);
    const pre = document.createElement('pre');pre.textContent = text;
    dialog.append(head, pre);document.body.append(dialog);
  }
  return Object.freeze({
    show() {if (!dialog) build();dialog.showModal();},
    dispose() {dialog?.remove();dialog = null;},
  });
}
