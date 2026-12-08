import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { installDiagnostics } from './services/diagnostics'
import { bindAppearance } from './composables/bindAppearance'
import { useAppearanceStore } from './stores/appearance'

const app = createApp(App)
app.use(createPinia())
app.onUnmount(bindAppearance(useAppearanceStore()))
installDiagnostics(app)
app.mount('#app')
