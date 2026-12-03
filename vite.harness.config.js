import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react(), { name:'m', enforce:'pre', resolveId(src) {
    if (src === 'firebase/firestore') return '/tmp/claude-0/sp/fsmock2.js'
    if (src === '../firebase') return '/tmp/claude-0/sp/firebase.js'
    if (src === '../AuthContext') return '/tmp/claude-0/sp/auth.jsx'
    if (src === '../lib/privateInfo' || src === './privateInfo') return '/tmp/claude-0/sp/priv.js'
  } }],
  server: { fs: { allow: ['/'] } },
})
