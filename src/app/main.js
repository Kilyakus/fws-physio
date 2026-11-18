import {createStudioApp} from '../studio/app.js';

createStudioApp().catch(error=>{
  console.error('[Physio Studio]',error);
  const app=document.querySelector('#app');
  app.replaceChildren();
  const message=document.createElement('div');message.className='startup startup-error';
  message.textContent=`Не удалось запустить Physio Studio: ${error.message}`;app.append(message);
});
