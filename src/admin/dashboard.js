/**
 * Admin dashboard for admin.html: runs, feedback and admin accounts.
 *
 * Restored from the static public/admin.html that was removed in 752d577,
 * updated for the current back end:
 *   - stats come from the admin_run_stats / admin_feedback_stats RPCs
 *     (supabase/migrations/0004_admin_stats.sql);
 *   - runs no longer store confidence_factor, so that stat/column is gone;
 *   - profile types are Dominant / Hybrid (older rows may still say
 *     Hidden / Aligned / Emerging);
 *   - no inline scripts or handlers, so it works under `script-src 'self'`.
 *
 * Kept free of bundler-only imports so it can be loaded as a plain ES module.
 */

import { resolveAdminSession, signOutAdmin, startAdminSignIn } from './session.js'

const PAGE_SIZE = 50

const ROLE_META = {
  explorer: { icon: '🧭', label: 'Explorer', labelVn: 'Nhà Khám Phá', color: '#7C3AED' },
  builder: { icon: '🛠️', label: 'Builder', labelVn: 'Nhà Kiến Tạo', color: '#0284C7' },
  operator: { icon: '⚙️', label: 'Operator', labelVn: 'Nhà Vận Hành', color: '#D97706' },
  connector: { icon: '🤝', label: 'Connector', labelVn: 'Người Kết Nối', color: '#16A34A' },
  communicator: {
    icon: '📣',
    label: 'Communicator',
    labelVn: 'Người Truyền Đạt',
    color: '#E11D48',
  },
}

const MISSION_NAMES = {
  1: 'M1 — Dòng sông Xanh',
  2: 'M2 — Trạm Y tế Không gian',
  3: 'M3 — Ngôi nhà Thông minh',
  4: 'M4 — Kho hàng Tự hành',
  5: 'M5 — Mạng lưới Drone',
  6: 'M6 — Cứu hộ Thảm họa',
}

const PROFILE_COLORS = {
  Dominant: '#843497',
  Hybrid: '#2563EB',
  Hidden: '#DB2777',
  Aligned: '#16A34A',
  Emerging: '#D97706',
}

const Q1_LABELS = {
  1: 'Rất không hài lòng',
  2: 'Chưa hài lòng',
  3: 'Bình thường',
  4: 'Hài lòng',
  5: 'Rất hài lòng',
}
const Q9_LABELS = {
  story: 'Câu chuyện & nhân vật',
  situations: 'Tình huống',
  roles: 'Khám phá vai trò',
  radar: 'Radar chart',
  careers: 'Gợi ý nghề',
  activities: 'Hoạt động phát triển',
  other: 'Khác',
}
const Q11_LABELS = {
  1: 'Rất không chính xác',
  2: 'Chưa chính xác',
  3: 'Khá chính xác',
  4: 'Chính xác',
  5: 'Rất chính xác',
}
const BUG_LABELS = {
  cant_proceed: 'Không thể chuyển màn hình',
  content_error: 'Nội dung sai',
  image_failed: 'Ảnh lỗi',
  no_result: 'Không có kết quả',
  ui_glitch: 'Giao diện lỗi',
  other: 'Khác',
}

/** Thrown when an admin request comes back 401 (cookie expired or revoked). */
class UnauthorizedError extends Error {}

export function roleLabel(key) {
  const m = ROLE_META[key]
  return m ? `${m.icon} ${m.label}` : String(key || '—')
}

export function missionLabel(id) {
  return MISSION_NAMES[id] || (id != null && id !== '' ? `M${id}` : '—')
}

export function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Highest positive final score as [roleKey, roundedScore], or null. */
export function topFinal(scores) {
  const final = scores?.final || {}
  const top = Object.entries(final)
    .filter(([, v]) => Number(v) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]))[0]
  if (!top) return null
  return [top[0], Math.round(Number(top[1]) * 10) / 10]
}

export function startAdminPage({ supabase, fetchImpl = fetch, doc = document }) {
  const $ = (id) => doc.getElementById(id)
  const el = (tag, props = {}, text) => {
    const node = doc.createElement(tag)
    Object.assign(node, props)
    if (text != null) node.textContent = String(text)
    return node
  }
  const show = (id) => $(id).classList.remove('hidden')
  const hide = (id) => $(id).classList.add('hidden')

  let currentOffset = 0
  let totalRows = 0
  let currentFeedbackOffset = 0
  let totalFeedbackRows = 0
  let currentAdminEmail = ''
  let cachedFeedbackRows = []
  let toastTimer = null

  function toast(msg, duration = 3000) {
    const t = $('toast')
    t.textContent = msg
    t.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => t.classList.remove('show'), duration)
  }

  async function api(path, init) {
    const res = await fetchImpl(path, { credentials: 'same-origin', ...init })
    if (res.status === 401) throw new UnauthorizedError('Unauthorized')
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))
    if (!data.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
    return data
  }

  function handleError(prefix, err) {
    if (err instanceof UnauthorizedError) {
      showGate({ state: 'signed-out', expired: true })
      return
    }
    console.error(err)
    toast(`${prefix}: ${err instanceof Error ? err.message : String(err)}`)
  }

  // ── Gate ──────────────────────────────────────────────
  function showGate({ state, email, message, expired }) {
    hide('checking-screen')
    hide('dashboard')
    hide('feedback-dashboard')
    hide('nav-tabs')
    hide('logged-bar')
    show('gate-screen')
    const note = $('gate-note')
    if (state === 'forbidden') {
      note.textContent = `${email || 'This Google account'} is not on the admin list. Ask an existing admin to add it, or sign in with another account.`
      hide('btn-signin')
      show('btn-gate-signout')
    } else if (state === 'error') {
      note.textContent = `Could not check your sign-in (${message}). Try again.`
      show('btn-signin')
      hide('btn-gate-signout')
    } else {
      note.textContent = expired
        ? 'Your admin session has ended. Sign in again to continue.'
        : 'Sign in with your authorised Google account.'
      show('btn-signin')
      hide('btn-gate-signout')
    }
  }

  function showDashboard(email) {
    currentAdminEmail = String(email || '').toLowerCase()
    $('user-email').textContent = currentAdminEmail
    hide('checking-screen')
    hide('gate-screen')
    show('nav-tabs')
    show('logged-bar')
    switchTab('runs')
    loadAdmins()
  }

  // ── Tabs ──────────────────────────────────────────────
  function switchTab(tab) {
    const runs = tab === 'runs'
    $('tab-btn-runs').classList.toggle('active', runs)
    $('tab-btn-feedback').classList.toggle('active', !runs)
    $('tab-btn-runs').setAttribute('aria-selected', String(runs))
    $('tab-btn-feedback').setAttribute('aria-selected', String(!runs))
    $('dashboard').classList.toggle('hidden', !runs)
    $('feedback-dashboard').classList.toggle('hidden', runs)
    $('btn-export-runs').classList.toggle('hidden', !runs)
    $('btn-export-feedback').classList.toggle('hidden', runs)
    if (runs) loadData()
    else loadFeedbackData()
  }

  function setLoadingRow(tbodyId, cols, text) {
    const tbody = $(tbodyId)
    tbody.textContent = ''
    const tr = el('tr')
    tr.appendChild(el('td', { colSpan: cols, className: 'loader' }, text))
    tbody.appendChild(tr)
  }

  function setEmptyRow(tbodyId, cols, text) {
    const tbody = $(tbodyId)
    tbody.textContent = ''
    const tr = el('tr')
    tr.appendChild(el('td', { colSpan: cols, className: 'empty' }, text))
    tbody.appendChild(tr)
  }

  // ── Runs ──────────────────────────────────────────────
  async function loadData() {
    const role = $('filter-role').value
    const mission = $('filter-mission').value
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(currentOffset) })
    if (role) params.set('role', role)
    if (mission) params.set('mission', mission)
    setLoadingRow('results-tbody', 8, 'Đang tải dữ liệu')
    try {
      const data = await api(`/api/results?${params}`)
      totalRows = Number(data.stats?.total) || 0
      renderDashboard(data)
    } catch (err) {
      setEmptyRow('results-tbody', 8, 'Không tải được dữ liệu')
      handleError('Lỗi tải dữ liệu', err)
    }
  }

  function renderDashboard(data) {
    const st = data.stats || {}
    $('s-total').textContent = String(st.total ?? 0)
    $('s-distinct').textContent = String(st.distinct_roles ?? 0)

    const topRole = (data.roleDist || [])[0]
    $('s-top-role').textContent = topRole ? roleLabel(topRole.key) : '—'
    const topMission = (data.missionDist || [])[0]
    $('s-top-mission').textContent = topMission
      ? `${missionLabel(topMission.mission_id)} (${topMission.count})`
      : '—'

    renderBars(
      'role-bars',
      data.roleDist || [],
      'key',
      (k) => ROLE_META[k]?.color || '#94A3B8',
      roleLabel,
    )
    renderBars('mission-bars', data.missionDist || [], 'mission_id', () => '#843497', missionLabel)
    renderBars(
      'profile-bars',
      data.profileDist || [],
      'profile_type',
      (k) => PROFILE_COLORS[k] || '#94A3B8',
      (k) => String(k),
    )

    renderTable(data.rows || [])
    updatePagination()
  }

  function renderBars(containerId, dist, keyField, colorFn, labelFn) {
    const container = $(containerId)
    container.textContent = ''
    if (!dist.length) {
      container.appendChild(el('div', { className: 'empty' }, 'Chưa có dữ liệu'))
      return
    }
    const max = Math.max(...dist.map((d) => Number(d.count) || 0), 1)
    for (const d of dist) {
      const key = d[keyField]
      const count = Number(d.count) || 0
      const label = labelFn(key)
      const row = el('div', { className: 'bar-row' })
      row.appendChild(el('div', { className: 'bar-label', title: label }, label))
      const track = el('div', { className: 'bar-track' })
      const fill = el('div', { className: 'bar-fill' }, count)
      fill.style.width = `${Math.round((count / max) * 100)}%`
      fill.style.background = colorFn(key)
      fill.style.opacity = '.85'
      track.appendChild(fill)
      row.appendChild(track)
      row.appendChild(el('div', { className: 'bar-count' }, count))
      container.appendChild(row)
    }
  }

  function roleBadge(key) {
    const k = String(key || '')
    return el('span', { className: 'role-badge' + (ROLE_META[k] ? ` role-${k}` : '') }, k ? roleLabel(k) : '—')
  }

  function renderTable(rows) {
    const tbody = $('results-tbody')
    tbody.textContent = ''
    if (!rows.length) {
      setEmptyRow('results-tbody', 8, 'Không có kết quả nào')
      return
    }
    rows.forEach((row, i) => {
      const tr = el('tr')
      tr.appendChild(el('td', { className: 'cell-muted' }, currentOffset + i + 1))
      tr.appendChild(el('td', { className: 'cell-muted cell-nowrap' }, formatDateTime(row.created_at)))
      tr.appendChild(el('td', {}, row.display_name || '—'))

      const tdPrimary = el('td')
      tdPrimary.appendChild(roleBadge(row.primary_role))
      tr.appendChild(tdPrimary)

      const tdSecondary = el('td')
      tdSecondary.appendChild(roleBadge(row.secondary_role))
      tr.appendChild(tdSecondary)

      const tdProfile = el('td')
      if (row.profile_type) {
        const p = String(row.profile_type)
        tdProfile.appendChild(
          el('span', { className: 'profile-badge' + (PROFILE_COLORS[p] ? ` profile-${p}` : '') }, p),
        )
      } else {
        tdProfile.textContent = '—'
      }
      tr.appendChild(tdProfile)

      const tdMission = el('td')
      tdMission.appendChild(el('span', { className: 'mission-badge' }, missionLabel(row.mission_id)))
      tr.appendChild(tdMission)

      const top = topFinal(row.scores)
      tr.appendChild(
        el('td', { className: 'score-cell' }, top ? `${ROLE_META[top[0]]?.label || top[0]} ${top[1]}` : '—'),
      )
      tbody.appendChild(tr)
    })
  }

  function updatePagination() {
    const start = currentOffset + 1
    const end = Math.min(currentOffset + PAGE_SIZE, totalRows)
    $('page-info').textContent = totalRows ? `${start}–${end} / ${totalRows}` : '0 kết quả'
    $('btn-prev').disabled = currentOffset === 0
    $('btn-next').disabled = end >= totalRows
  }

  // ── Feedback ──────────────────────────────────────────
  async function loadFeedbackData() {
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(currentFeedbackOffset),
    })
    setLoadingRow('feedback-tbody', 9, 'Đang tải dữ liệu phản hồi')
    try {
      const data = await api(`/api/feedback?${params}`)
      totalFeedbackRows = Number(data.stats?.total) || 0
      const st = data.stats || {}
      $('fb-s-total').textContent = String(st.total ?? 0)
      $('fb-s-q1').textContent = st.avg_q1 != null ? Number(st.avg_q1).toFixed(2) : '—'
      $('fb-s-q11').textContent = st.avg_q11 != null ? Number(st.avg_q11).toFixed(2) : '—'
      $('fb-s-bugs').textContent = String(st.bug_reports_count ?? 0)
      renderFeedbackTable(data.rows || [])
      updateFeedbackPagination()
    } catch (err) {
      setEmptyRow('feedback-tbody', 9, 'Không tải được phản hồi')
      handleError('Lỗi tải phản hồi', err)
    }
  }

  function renderFeedbackTable(rows) {
    cachedFeedbackRows = rows
    const tbody = $('feedback-tbody')
    tbody.textContent = ''
    if (!rows.length) {
      setEmptyRow('feedback-tbody', 9, 'Chưa có phản hồi nào')
      return
    }
    rows.forEach((row, i) => {
      const a = row.answers || {}
      const tr = el('tr')
      tr.appendChild(el('td', { className: 'cell-muted' }, currentFeedbackOffset + i + 1))
      tr.appendChild(el('td', { className: 'cell-muted cell-nowrap' }, formatDateTime(row.created_at)))
      tr.appendChild(el('td', { className: 'cell-mono' }, row.run_id ? `${String(row.run_id).slice(0, 8)}…` : '—'))
      tr.appendChild(el('td', {}, a.q1 ? `${a.q1}/5 (${Q1_LABELS[a.q1] || ''})` : '—'))
      tr.appendChild(el('td', {}, a.q9 ? Q9_LABELS[a.q9] || String(a.q9) : '—'))
      tr.appendChild(el('td', {}, a.q11 ? `${a.q11}/5 (${Q11_LABELS[a.q11] || ''})` : '—'))
      tr.appendChild(el('td', { className: 'cell-clip', title: a.q10 || '' }, a.q10 || '—'))

      const tdBugs = el('td')
      if (Array.isArray(a.q13) && a.q13.length > 0) {
        tdBugs.appendChild(el('span', { className: 'role-badge bug-badge' }, `${a.q13.length} lỗi`))
      } else {
        tdBugs.textContent = '0'
      }
      tr.appendChild(tdBugs)

      const tdAction = el('td')
      const btn = el('button', { type: 'button', className: 'small-btn' }, 'Xem')
      btn.addEventListener('click', () => openDetailsModal(i))
      tdAction.appendChild(btn)
      tr.appendChild(tdAction)
      tbody.appendChild(tr)
    })
  }

  function openDetailsModal(index) {
    const row = cachedFeedbackRows[index]
    if (!row) return
    const a = row.answers || {}
    const container = $('details-modal-content')
    container.textContent = ''
    const addItem = (q, ans) => {
      const item = el('div', { className: 'modal-item' })
      item.appendChild(el('div', { className: 'modal-item-q' }, q))
      item.appendChild(el('div', {}, ans || '—'))
      container.appendChild(item)
    }
    const scale = (v) => (v ? `${v}/5` : '—')
    addItem('Thời gian gửi', row.created_at ? new Date(row.created_at).toLocaleString('vi-VN') : '—')
    addItem('Run ID', row.run_id || 'Không có (Guest)')
    addItem('Q1. Trải nghiệm chung', a.q1 ? `${a.q1}/5 - ${Q1_LABELS[a.q1] || ''}` : '—')
    addItem('Q2. Nội dung câu chuyện thú vị', scale(a.q2))
    addItem('Q3. Tình huống dễ hiểu', scale(a.q3))
    addItem('Q4. Các lựa chọn phù hợp', scale(a.q4))
    addItem('Q5. Giao diện dễ sử dụng', scale(a.q5))
    addItem('Q6. Kết quả phản ánh đúng về bản thân', scale(a.q6))
    addItem('Q7. Báo cáo kết quả hữu ích', scale(a.q7))
    addItem('Q8. Thời lượng trải nghiệm phù hợp', scale(a.q8))
    addItem('Q9. Thích phần nào nhất', a.q9 ? Q9_LABELS[a.q9] || String(a.q9) : '—')
    addItem('Q10. Điều khó hiểu / chưa thoải mái', a.q10 || '—')
    addItem('Q11. Độ chính xác của kết quả', a.q11 ? `${a.q11}/5 - ${Q11_LABELS[a.q11] || ''}` : '—')
    addItem('Q12. Điểm trong kết quả chưa giống bạn', a.q12 || '—')
    const bugs = Array.isArray(a.q13) ? a.q13.map((b) => BUG_LABELS[b] || b).join(', ') : ''
    addItem('Q13. Lỗi gặp phải', bugs || 'Không có')
    addItem('Đồng ý điều khoản', row.consent_given ? 'Đã đồng ý' : 'Chưa')
    show('details-modal')
    $('btn-close-details').focus()
  }

  function closeDetailsModal() {
    hide('details-modal')
  }

  function updateFeedbackPagination() {
    const start = currentFeedbackOffset + 1
    const end = Math.min(currentFeedbackOffset + PAGE_SIZE, totalFeedbackRows)
    $('fb-page-info').textContent = totalFeedbackRows
      ? `${start}–${end} / ${totalFeedbackRows}`
      : '0 kết quả'
    $('btn-fb-prev').disabled = currentFeedbackOffset === 0
    $('btn-fb-next').disabled = end >= totalFeedbackRows
  }

  // ── Admin accounts ────────────────────────────────────
  async function loadAdmins() {
    show('admins-loader')
    $('admins-list').textContent = ''
    try {
      const data = await api('/api/admins')
      renderAdmins(data.admins || [])
    } catch (err) {
      renderAdmins([])
      handleError('Lỗi tải admin', err)
    } finally {
      hide('admins-loader')
    }
  }

  function renderAdmins(admins) {
    const list = $('admins-list')
    list.textContent = ''
    if (!admins.length) {
      list.appendChild(
        el(
          'div',
          { className: 'empty' },
          'Chưa có admin trong database. Bootstrap allowlist vẫn đang được dùng.',
        ),
      )
      return
    }
    for (const admin of admins) {
      const row = el('div', { className: 'admin-row' })
      const info = el('div')
      info.appendChild(el('div', { className: 'admin-email' }, admin.email || '—'))
      const created = admin.created_at ? formatDateTime(admin.created_at) : 'unknown time'
      info.appendChild(
        el('div', { className: 'admin-meta' }, `Added ${created}${admin.created_by ? ` by ${admin.created_by}` : ''}`),
      )
      const remove = el('button', { type: 'button', className: 'danger' }, 'Delete')
      remove.disabled =
        String(admin.email || '').toLowerCase() === currentAdminEmail || admins.length <= 1
      remove.addEventListener('click', () => deleteAdminAccount(admin.email))
      row.appendChild(info)
      row.appendChild(remove)
      list.appendChild(row)
    }
  }

  async function addAdminAccount(event) {
    event.preventDefault()
    const input = $('admin-email-input')
    const button = $('admin-add-button')
    const email = input.value.trim()
    if (!email) return
    button.disabled = true
    try {
      await api('/api/admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      input.value = ''
      toast('Admin added')
      await loadAdmins()
    } catch (err) {
      handleError('Lỗi thêm admin', err)
    } finally {
      button.disabled = false
    }
  }

  async function deleteAdminAccount(email) {
    if (!email) return
    if (!window.confirm(`Remove ${email} from the admin list?`)) return
    try {
      await api(`/api/admins?email=${encodeURIComponent(email)}`, { method: 'DELETE' })
      toast('Admin deleted')
      await loadAdmins()
    } catch (err) {
      handleError('Lỗi xoá admin', err)
    }
  }

  // ── Wiring ────────────────────────────────────────────
  function fillFilters() {
    const roleSel = $('filter-role')
    for (const [key, m] of Object.entries(ROLE_META)) {
      roleSel.appendChild(el('option', { value: key }, `${m.label} (${m.labelVn})`))
    }
    const missionSel = $('filter-mission')
    for (const id of Object.keys(MISSION_NAMES)) {
      missionSel.appendChild(el('option', { value: id }, missionLabel(id)))
    }
  }

  // A plain link download cannot see a 401, so the browser would save the
  // error body as a file. Check the session first and send an expired admin
  // back to the gate, the same way the other admin requests do.
  async function download(href, message) {
    try {
      const res = await fetchImpl('/api/auth/status', { credentials: 'same-origin' })
      const status = await res.json().catch(() => ({}))
      if (!res.ok || !status.authenticated) throw new UnauthorizedError('Unauthorized')
    } catch (err) {
      handleError('Export failed', err)
      return
    }
    const a = el('a', { href, download: '' })
    doc.body.appendChild(a)
    a.click()
    a.remove()
    toast(message)
  }

  async function signOut() {
    try {
      await signOutAdmin({ supabase, fetchImpl })
    } catch (err) {
      console.error(err)
    }
    showGate({ state: 'signed-out' })
  }

  fillFilters()
  $('tab-btn-runs').addEventListener('click', () => switchTab('runs'))
  $('tab-btn-feedback').addEventListener('click', () => switchTab('feedback'))
  $('filter-role').addEventListener('change', () => {
    currentOffset = 0
    loadData()
  })
  $('filter-mission').addEventListener('change', () => {
    currentOffset = 0
    loadData()
  })
  $('btn-refresh-runs').addEventListener('click', loadData)
  $('btn-prev').addEventListener('click', () => {
    if (currentOffset === 0) return
    currentOffset = Math.max(0, currentOffset - PAGE_SIZE)
    loadData()
  })
  $('btn-next').addEventListener('click', () => {
    currentOffset += PAGE_SIZE
    loadData()
  })
  $('btn-refresh-feedback').addEventListener('click', loadFeedbackData)
  $('btn-fb-prev').addEventListener('click', () => {
    if (currentFeedbackOffset === 0) return
    currentFeedbackOffset = Math.max(0, currentFeedbackOffset - PAGE_SIZE)
    loadFeedbackData()
  })
  $('btn-fb-next').addEventListener('click', () => {
    currentFeedbackOffset += PAGE_SIZE
    loadFeedbackData()
  })
  $('btn-close-details').addEventListener('click', closeDetailsModal)
  $('details-modal').addEventListener('click', (e) => {
    if (e.target === $('details-modal')) closeDetailsModal()
  })
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDetailsModal()
  })
  $('admin-add-form').addEventListener('submit', addAdminAccount)
  $('btn-refresh-admins').addEventListener('click', loadAdmins)
  $('btn-export-runs').addEventListener('click', () => download('/api/export', 'Đang tải file CSV…'))
  $('btn-export-feedback').addEventListener('click', () =>
    download('/api/export-feedback', 'Đang tải file Feedback CSV…'),
  )
  $('btn-logout').addEventListener('click', signOut)
  $('btn-gate-signout').addEventListener('click', signOut)
  $('btn-signin').addEventListener('click', async () => {
    try {
      await startAdminSignIn({ supabase })
    } catch (err) {
      handleError('Sign-in failed', err)
    }
  })

  return resolveAdminSession({ supabase, fetchImpl }).then((result) => {
    if (result.state === 'admin') showDashboard(result.email)
    else showGate(result)
    return result
  })
}
