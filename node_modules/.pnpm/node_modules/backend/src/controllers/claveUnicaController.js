const axios  = require('axios')
const jwt    = require('jsonwebtoken')
const db     = require('../config/database')
const logger = require('../config/logger')

// ── Normalizar RUT chileno ────────────────────────────────
const normalizarRut = (rut) =>
  String(rut).replace(/\./g, '').replace(/-/g, '').toUpperCase().trim()

const formatearRut = (numero, dv) => {
  const num = String(numero).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${num}-${dv}`
}

// ── PASO 1: Redirigir a ClaveÚnica ───────────────────────
exports.iniciarLogin = (req, res) => {
  const { tipo = 'paciente' } = req.query // 'paciente' o 'admin'

  const params = new URLSearchParams({
    client_id:     process.env.CLAVEUNICA_CLIENT_ID,
    redirect_uri:  process.env.CLAVEUNICA_REDIRECT_URI,
    response_type: 'code',
    scope:         'openid run name email',
    state:         Buffer.from(JSON.stringify({
      tipo,
      ts: Date.now(),
    })).toString('base64'),
  })

  const url = `${process.env.CLAVEUNICA_AUTH_URL}?${params.toString()}`
  logger.info(`Redirigiendo a ClaveÚnica: tipo=${tipo}`)
  res.redirect(url)
}

// ── PASO 2: Callback de ClaveÚnica ────────────────────────
exports.callback = async (req, res) => {
  const { code, state, error } = req.query
  const frontendUrl = process.env.FRONTEND_URL

  // Error del proveedor
  if (error) {
    logger.error('Error ClaveÚnica:', error)
    return res.redirect(
      `${frontendUrl}/examenes?error=claveunica_error&msg=${encodeURIComponent('Autenticación cancelada')}`
    )
  }

  if (!code) {
    return res.redirect(
      `${frontendUrl}/examenes?error=no_code&msg=${encodeURIComponent('No se recibió código de autorización')}`
    )
  }

  // Decodificar state
  let stateData = { tipo: 'paciente' }
  try {
    stateData = JSON.parse(Buffer.from(state, 'base64').toString('utf8'))
  } catch { /* usar default */ }

  try {
    // ── Intercambiar código por token ─────────────────────
    const tokenResponse = await axios.post(
      process.env.CLAVEUNICA_TOKEN_URL,
      new URLSearchParams({
        client_id:     process.env.CLAVEUNICA_CLIENT_ID,
        client_secret: process.env.CLAVEUNICA_CLIENT_SECRET,
        redirect_uri:  process.env.CLAVEUNICA_REDIRECT_URI,
        grant_type:    'authorization_code',
        code,
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 10000,
      }
    )

    const { access_token } = tokenResponse.data

    // ── Obtener información del usuario ───────────────────
    const userResponse = await axios.get(
      process.env.CLAVEUNICA_USERINFO_URL,
      {
        headers: { Authorization: `Bearer ${access_token}` },
        timeout: 10000,
      }
    )

    const userData = userResponse.data

    // La API de ClaveÚnica devuelve:
    // { RolUnico: { numero, DV, tipo }, name: { nombres, apellidos } }
    const rutNumero = userData.RolUnico?.numero
    const rutDV     = userData.RolUnico?.DV
    const nombres   = userData.name?.nombres?.join(' ') ?? ''
    const apellidos = userData.name?.apellidos?.join(' ') ?? ''
    const email     = userData.email ?? null

    if (!rutNumero || !rutDV) {
      throw new Error('ClaveÚnica no devolvió RUT válido')
    }

    const rutFormateado  = formatearRut(rutNumero, rutDV)
    const rutNormalizado = normalizarRut(rutFormateado)
    const nombreCompleto = `${nombres} ${apellidos}`.trim()

    logger.info(`ClaveÚnica login: ${rutNormalizado} (${nombreCompleto})`)

    // ── Buscar o crear paciente en BD ─────────────────────
    let pacienteResult = await db.query(
      'SELECT * FROM pacientes WHERE rut = $1',
      [rutNormalizado]
    )

    if (pacienteResult.rows.length === 0) {
      // Crear paciente nuevo
      pacienteResult = await db.query(
        `INSERT INTO pacientes (rut, nombre, email, clave_unica_sub, activo)
         VALUES ($1, $2, $3, $4, true) RETURNING *`,
        [rutNormalizado, nombreCompleto, email, String(rutNumero)]
      )
      logger.info(`Nuevo paciente creado via ClaveÚnica: ${rutNormalizado}`)
    } else {
      // Actualizar nombre/email si cambió
      await db.query(
        `UPDATE pacientes SET
           nombre          = COALESCE(NULLIF($1,''), nombre),
           email           = COALESCE($2, email),
           clave_unica_sub = $3,
           updated_at      = NOW()
         WHERE rut = $4`,
        [nombreCompleto, email, String(rutNumero), rutNormalizado]
      )
    }

    const paciente = pacienteResult.rows[0]

    // ── Generar JWT interno ───────────────────────────────
    const token = jwt.sign(
      {
        sub:    paciente.id,
        rut:    paciente.rut,
        nombre: paciente.nombre,
        tipo:   'paciente',
        via:    'claveunica',
      },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    )

    // ── Redirigir al frontend con token ───────────────────
    const destino = stateData.tipo === 'paciente'
      ? `/examenes?token=${token}&nombre=${encodeURIComponent(nombreCompleto)}&rut=${encodeURIComponent(rutFormateado)}&via=claveunica`
      : `/admin/dashboard?token=${token}`

    res.redirect(`${frontendUrl}${destino}`)
  } catch (error) {
    logger.error('Error en callback ClaveÚnica:', error.message)

    // Redirect con error amigable
    res.redirect(
      `${frontendUrl}/examenes?error=auth_failed&msg=${encodeURIComponent('Error al conectar con ClaveÚnica. Intenta con RUT y contraseña.')}`
    )
  }
}

// ── Verificar token de paciente (middleware) ──────────────
exports.verificarTokenPaciente = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'No autenticado' })
    }

    const token   = authHeader.split(' ')[1]
    const decoded = jwt.verify(token, process.env.JWT_SECRET)

    if (decoded.tipo !== 'paciente') {
      return res.status(403).json({ success: false, message: 'Acceso no permitido' })
    }

    req.paciente = decoded
    next()
  } catch {
    res.status(401).json({ success: false, message: 'Token inválido o expirado' })
  }
}