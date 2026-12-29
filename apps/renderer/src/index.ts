import './assets/styles/index.scss';

import App from './App.vue';
import { vLoading } from './components/base/base-crystal-loading/directive';

createApp(App).directive('loading', vLoading).mount('#root');
