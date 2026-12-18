// Entry point for admin.html (built as a second Vite page, see vite.config.js).
import './admin.css'
import { supabase } from '../lib/supabase.js'
import { startAdminPage } from './dashboard.js'

startAdminPage({ supabase })
