const db      = require('../config/database')
const bcrypt  = require('bcryptjs')
const path    = require('path')
const fs      = require('fs')
const logger  = require('../config/logger')

// ── Generar contraseña aleatoria ──────────────────────────
const generarPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let pw = ''
  for (let i = 0; i < 8; i++) {
    pw += chars[Math.floor(Math.random() * chars.length)]
  }
  return pw
}

// ── Formatear RUT chileno ─────────────────────────────────
const normalizarRut = (rut) => {
  return rut.replace(/\./g, '').replace(/-/g, '').toUpperCase().trim()
}

// ── SUBIR EXAMEN (admin/profesional) ─────────────────────
exports.subirExamen = async (req, res, next) => {
  try {
    const {
      rut_paciente,
      nombre_paciente,
      tipo_examen_id,
      fecha_examen,
      observaciones,
      dias_vigencia = 30,
    } = req.body

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Archivo PDF requerido' })
    }
    if (!rut_paciente || !tipo_examen_id || !fecha_examen) {
      return res.status(400).json({ success: false, message: 'RUT, tipo de examen y fecha son requeridos' })
    }

    const rutNorm = normalizarRut(rut_paciente)

    // Buscar o crear paciente
    let paciente = await db.query(
      'SELECT * FROM pacientes WHERE rut = $1', [rutNorm]
    )

    if (paciente.rows.length === 0) {
      if (!nombre_paciente) {
        return res.status(400).json({ success: false, message: 'El paciente no existe. Proporciona su nombre para crearlo.' })
      }
      const nuevo = await db.query(
        'INSERT INTO pacientes (rut, nombre) VALUES ($1, $2) RETURNING *',
        [rutNorm, nombre_paciente]
      )
      paciente = { rows: [nuevo.rows[0]] }
    }

    const pac = paciente.rows[0]

    // Verificar tipo de examen
    const tipoResult = await db.query(
      'SELECT * FROM tipos_examen WHERE id = $1 AND activo = true',
      [tipo_examen_id]
    )
    if (tipoResult.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Tipo de examen inválido' })
    }
    const tipo = tipoResult.rows[0]

    // Generar contraseña
    const passwordPlana = generarPassword()
    const passwordHash  = await bcrypt.hash(passwordPlana, 10)

    // Calcular expiración
    const expiracion = new Date()
    expiracion.setDate(expiracion.getDate() + parseInt(dias_vigencia))

    // URL del archivo
    const archivoUrl = `/uploads/examenes/${req.file.filename}`

    // Guardar en BD
    const examen = await db.query(
      `INSERT INTO examenes
        (paciente_id, tipo_examen_id, profesional_id, archivo_url,
         archivo_nombre, fecha_examen, observaciones, requiere_ayuno,
         password_hash, password_expira, descargas_max)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        pac.id,
        tipo_examen_id,
        req.user.id,
        archivoUrl,
        req.file.originalname,
        fecha_examen,
        observaciones || null,
        tipo.requiere_ayuno,
        passwordHash,
        expiracion,
        20,
      ]
    )

    logger.info(`Examen subido: ${tipo.nombre} para ${rutNorm}`)

    // Respuesta con password en claro (solo esta vez)
    res.status(201).json({
      success:  true,
      message:  'Examen subido exitosamente',
      data: {
        examen_id:        examen.rows[0].id,
        paciente_nombre:  pac.nombre,
        paciente_rut:     pac.rut,
        tipo_examen:      tipo.nombre,
        fecha_examen,
        password_temporal: passwordPlana,
        expira_en:        `${dias_vigencia} días`,
        instrucciones:    tipo.instrucciones,
      },
    })
  } catch (error) {
    logger.error('Error subiendo examen:', error)
    next(error)
  }
}

// ── LOGIN PACIENTE (RUT + password) ──────────────────────
exports.loginPaciente = async (req, res, next) => {
  try {
    const { rut, password } = req.body
    if (!rut || !password) {
      return res.status(400).json({ success: false, message: 'RUT y contraseña requeridos' })
    }

    const rutNorm = normalizarRut(rut)
    const result  = await db.query(
      'SELECT * FROM pacientes WHERE rut = $1 AND activo = true',
      [rutNorm]
    )

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'RUT no encontrado o sin exámenes disponibles' })
    }

    const paciente = result.rows[0]

    if (!paciente.hash_password) {
      return res.status(401).json({ success: false, message: 'Use la contraseña entregada por su médico para acceder a sus exámenes' })
    }

    const valida = await bcrypt.compare(password, paciente.hash_password)
    if (!valida) {
      return res.status(401).json({ success: false, message: 'Contraseña incorrecta' })
    }

    const jwt   = require('jsonwebtoken')
    const token = jwt.sign(
      { sub: paciente.id, rut: paciente.rut, tipo: 'paciente' },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    )

    res.json({
      success: true,
      data: {
        token,
        paciente: { id: paciente.id, nombre: paciente.nombre, rut: paciente.rut },
      },
    })
  } catch (error) {
    next(error)
  }
}

// ── ACCESO CON CONTRASEÑA DE EXAMEN ──────────────────────
exports.accederExamen = async (req, res, next) => {
  try {
    const { rut, password } = req.body
    if (!rut || !password) {
      return res.status(400).json({ success: false, message: 'RUT y contraseña requeridos' })
    }

    const rutNorm = normalizarRut(rut)

    // Buscar paciente
    const pacResult = await db.query(
      'SELECT * FROM pacientes WHERE rut = $1 AND activo = true',
      [rutNorm]
    )
    if (pacResult.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'RUT no registrado en el sistema' })
    }

    const paciente = pacResult.rows[0]

    // Buscar exámenes activos del paciente y probar la contraseña
    const examResult = await db.query(
      `SELECT e.*, t.nombre as tipo_nombre, t.grupo, t.instrucciones,
              t.requiere_ayuno, t.horas_ayuno
       FROM examenes e
       JOIN tipos_examen t ON e.tipo_examen_id = t.id
       WHERE e.paciente_id = $1
         AND e.activo = true
         AND e.deleted_at IS NULL
         AND (e.password_expira IS NULL OR e.password_expira > NOW())
         AND e.descargas_count < e.descargas_max
       ORDER BY e.fecha_examen DESC`,
      [paciente.id]
    )

    if (examResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'No hay exámenes disponibles para este RUT' })
    }

    // Verificar la contraseña contra los exámenes del paciente
    let examenesAutorizados = []
    for (const examen of examResult.rows) {
      const match = await bcrypt.compare(password, examen.password_hash)
      if (match) {
        examenesAutorizados.push(examen)
      }
    }

    if (examenesAutorizados.length === 0) {
      return res.status(401).json({ success: false, message: 'Contraseña incorrecta o expirada' })
    }

    // Generar token temporal para descargas
    const jwt   = require('jsonwebtoken')
    const token = jwt.sign(
      { sub: paciente.id, rut: paciente.rut, tipo: 'paciente' },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    )

    res.json({
      success: true,
      data: {
        token,
        paciente: { nombre: paciente.nombre, rut: paciente.rut },
        examenes: examenesAutorizados.map(e => ({
          id:             e.id,
          tipo:           e.tipo_nombre,
          grupo:          e.grupo,
          fecha_examen:   e.fecha_examen,
          observaciones:  e.observaciones,
          requiere_ayuno: e.requiere_ayuno,
          horas_ayuno:    e.horas_ayuno,
          instrucciones:  e.instrucciones,
          expira:         e.password_expira,
          descargas_restantes: e.descargas_max - e.descargas_count,
        })),
      },
    })
  } catch (error) {
    next(error)
  }
}

// ── DESCARGAR PDF ─────────────────────────────────────────
exports.descargarExamen = async (req, res, next) => {
  try {
    const { id } = req.params
    const jwt     = require('jsonwebtoken')

    // Verificar token
    const authHeader = req.headers.authorization
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'No autorizado' })
    }

    let decoded
    try {
      decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET)
    } catch {
      return res.status(401).json({ success: false, message: 'Token inválido o expirado' })
    }

    // Verificar que el examen pertenece al paciente
    const result = await db.query(
      `SELECT e.*, p.rut FROM examenes e
       JOIN pacientes p ON e.paciente_id = p.id
       WHERE e.id = $1 AND p.id = $2
         AND e.activo = true AND e.deleted_at IS NULL`,
      [id, decoded.sub]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Examen no encontrado' })
    }

    const examen = result.rows[0]

    // Verificar límites
    if (examen.password_expira && new Date(examen.password_expira) < new Date()) {
      return res.status(403).json({ success: false, message: 'El acceso a este examen ha expirado' })
    }
    if (examen.descargas_count >= examen.descargas_max) {
      return res.status(403).json({ success: false, message: 'Límite de descargas alcanzado' })
    }

    // Verificar que el archivo existe
    const filePath = path.join(__dirname, '../../', examen.archivo_url)
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Archivo no encontrado en el servidor' })
    }

    // Registrar descarga
    await db.query(
      `UPDATE examenes SET descargas_count = descargas_count + 1 WHERE id = $1`,
      [id]
    )
    await db.query(
      `INSERT INTO log_descargas (examen_id, paciente_id, ip_address, user_agent)
       VALUES ($1, $2, $3, $4)`,
      [id, decoded.sub, req.ip, req.headers['user-agent']]
    )

    // Enviar archivo
    const nombreDescarga = examen.archivo_nombre || `examen_${id}.pdf`
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${nombreDescarga}"`)
    res.sendFile(filePath)
  } catch (error) {
    next(error)
  }
}

// ── LISTAR EXÁMENES ADMIN ─────────────────────────────────
exports.listarExamenesAdmin = async (req, res, next) => {
  try {
    const { rut, tipo, page = 1, limit = 20 } = req.query
    const offset = (page - 1) * limit

    let query = `
      SELECT e.*, p.rut, p.nombre as paciente_nombre,
             t.nombre as tipo_nombre, t.grupo,
             u.nombre as profesional_nombre
      FROM examenes e
      JOIN pacientes p ON e.paciente_id = p.id
      JOIN tipos_examen t ON e.tipo_examen_id = t.id
      LEFT JOIN usuarios u ON e.profesional_id = u.id
      WHERE e.deleted_at IS NULL
    `
    const params = []

    if (rut) {
      params.push(normalizarRut(rut))
      query += ` AND p.rut = $${params.length}`
    }
    if (tipo) {
      params.push(tipo)
      query += ` AND e.tipo_examen_id = $${params.length}`
    }

    query += ` ORDER BY e.fecha_subida DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`
    params.push(limit, offset)

    const result = await db.query(query, params)

    res.json({ success: true, data: result.rows, total: result.rowCount })
  } catch (error) {
    next(error)
  }
}

// ── REGENERAR CONTRASEÑA ──────────────────────────────────
exports.regenerarPassword = async (req, res, next) => {
  try {
    const { id } = req.params
    const { dias_vigencia = 30 } = req.body

    const passwordPlana = generarPassword()
    const passwordHash  = await bcrypt.hash(passwordPlana, 10)
    const expiracion    = new Date()
    expiracion.setDate(expiracion.getDate() + parseInt(dias_vigencia))

    const result = await db.query(
      `UPDATE examenes SET
         password_hash    = $1,
         password_expira  = $2,
         descargas_count  = 0,
         descargas_max    = 20
       WHERE id = $3 AND deleted_at IS NULL
       RETURNING id`,
      [passwordHash, expiracion, id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Examen no encontrado' })
    }

    res.json({
      success: true,
      data: {
        nueva_password: passwordPlana,
        expira_en:      `${dias_vigencia} días`,
      },
    })
  } catch (error) {
    next(error)
  }
}

// ── ELIMINAR EXAMEN ───────────────────────────────────────
exports.eliminarExamen = async (req, res, next) => {
  try {
    const result = await db.query(
      'UPDATE examenes SET deleted_at = NOW(), activo = false WHERE id = $1 RETURNING id',
      [req.params.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Examen no encontrado' })
    }
    res.json({ success: true, message: 'Examen eliminado' })
  } catch (error) {
    next(error)
  }
}

// ── OBTENER EXÁMENES DEL PACIENTE AUTENTICADO ─────────────
exports.misExamenes = async (req, res, next) => {
  try {
    const pacienteId = req.paciente.sub; // viene del token (de verificarTokenPaciente)
    const result = await db.query(
      `SELECT e.id, t.nombre as tipo, t.grupo, t.instrucciones,
              t.requiere_ayuno, t.horas_ayuno,
              e.fecha_examen, e.observaciones,
              e.password_expira,
              (e.descargas_max - e.descargas_count) as descargas_restantes
       FROM examenes e
       JOIN tipos_examen t ON e.tipo_examen_id = t.id
       WHERE e.paciente_id = $1
         AND e.activo = true
         AND e.deleted_at IS NULL
         AND (e.password_expira IS NULL OR e.password_expira > NOW())
         AND e.descargas_count < e.descargas_max
       ORDER BY e.fecha_examen DESC`,
      [pacienteId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error en misExamenes:', error);
    next(error);
  }
};

// ── TIPOS DE EXAMEN ───────────────────────────────────────
exports.getTiposExamen = async (req, res, next) => {
  try {
    const result = await db.query(
      'SELECT * FROM tipos_examen WHERE activo = true ORDER BY grupo, nombre'
    )
    res.json({ success: true, data: result.rows })
  } catch (error) {
    next(error)
  }
}