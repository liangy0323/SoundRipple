import './assets/styles/index.scss';

import App from './App.vue';
import { vLoading } from './components/base/base-crystal-loading/directive';
import { router } from './router';

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.directive('loading', vLoading);
void router.isReady().then(() => app.mount('#root'));
