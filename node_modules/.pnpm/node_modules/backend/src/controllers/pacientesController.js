const db = require('../config/database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const logger = require('../config/logger');

// ── VALIDAR RUT CHILENO (formato y dígito verificador) ─────
const validarRut = (rut) => {
  // Se espera un rut sin puntos ni guión, solo números y posible 'K' al final
  const clean = rut.replace(/\./g, '').replace(/-/g, '').toUpperCase();
  if (!/^[0-9]+[0-9K]$/.test(clean)) return false;
  const cuerpo = clean.slice(0, -1);
  const dv = clean.slice(-1);
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const dvEsperado = 11 - (suma % 11);
  const dvCalculado = dvEsperado === 11 ? '0' : dvEsperado === 10 ? 'K' : dvEsperado.toString();
  return dvCalculado === dv;
};

// ── REGISTRO DE PACIENTE (primera vez o actualización) ─────
exports.registroPaciente = async (req, res, next) => {
  try {
    let { rut, email, nombre, telefono, password } = req.body;
    if (!rut || !email || !nombre || !password) {
      return res.status(400).json({ success: false, message: 'RUT, email, nombre y contraseña son requeridos' });
    }

    // 1. Normalizar RUT (eliminar puntos, guiones, espacios)
    const rutNorm = rut.replace(/\./g, '').replace(/-/g, '').toUpperCase().trim();

    // 2. Validar RUT (ya normalizado)
    if (!validarRut(rutNorm)) {
      return res.status(400).json({ success: false, message: 'RUT inválido' });
    }

    // 3. Verificar que el email no esté registrado por otro paciente
    const emailExistente = await db.query(
      'SELECT id FROM pacientes WHERE email = $1 AND id IS NOT NULL',
      [email.toLowerCase()]
    );
    if (emailExistente.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'El correo ya está registrado' });
    }

    // 4. Buscar paciente por RUT
    let paciente = await db.query('SELECT * FROM pacientes WHERE rut = $1', [rutNorm]);
    const passwordHash = await bcrypt.hash(password, 10);

    if (paciente.rows.length === 0) {
      // Crear nuevo paciente
      const nuevo = await db.query(
        `INSERT INTO pacientes (rut, nombre, email, telefono, password_hash, registro_completo)
         VALUES ($1, $2, $3, $4, $5, true) RETURNING id, rut, nombre, email, telefono`,
        [rutNorm, nombre, email.toLowerCase(), telefono || null, passwordHash]
      );
      paciente = nuevo.rows[0];
    } else {
      // Actualizar paciente existente (asocia email y contraseña)
      const actualizado = await db.query(
        `UPDATE pacientes 
         SET nombre = COALESCE($1, nombre), email = $2, telefono = COALESCE($3, telefono), 
             password_hash = $4, registro_completo = true
         WHERE rut = $5 RETURNING id, rut, nombre, email, telefono`,
        [nombre, email.toLowerCase(), telefono, passwordHash, rutNorm]
      );
      paciente = actualizado.rows[0];
    }

    // 5. Generar token JWT
    const token = jwt.sign(
      { sub: paciente.id, rut: paciente.rut, tipo: 'paciente' },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      success: true,
      message: 'Registro exitoso',
      data: {
        token,
        paciente: { id: paciente.id, nombre: paciente.nombre, rut: paciente.rut, email: paciente.email }
      }
    });
  } catch (error) {
    logger.error('Error en registro de paciente:', error);
    next(error);
  }
};

// ── LOGIN CON EMAIL + CONTRASEÑA ─────────────────────────
exports.loginPaciente = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email y contraseña requeridos' });
    }

    const result = await db.query(
      'SELECT * FROM pacientes WHERE email = $1 AND registro_completo = true',
      [email.toLowerCase()]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
    }
    const paciente = result.rows[0];
    const valido = await bcrypt.compare(password, paciente.password_hash);
    if (!valido) {
      return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
    }

    const token = jwt.sign(
      { sub: paciente.id, rut: paciente.rut, tipo: 'paciente' },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      data: {
        token,
        paciente: { id: paciente.id, nombre: paciente.nombre, rut: paciente.rut, email: paciente.email }
      }
    });
  } catch (error) {
    logger.error('Error en login de paciente:', error);
    next(error);
  }
};

// ── OBTENER EXÁMENES DEL PACIENTE AUTENTICADO ─────────────
exports.misExamenes = async (req, res, next) => {
  try {
    const pacienteId = req.user.sub; // viene del token (authenticatePaciente)
    const result = await db.query(
      `SELECT e.*, t.nombre as tipo_nombre, t.grupo, t.instrucciones,
              t.requiere_ayuno, t.horas_ayuno,
              e.descargas_max - e.descargas_count as descargas_restantes
       FROM examenes e
       JOIN tipos_examen t ON e.tipo_examen_id = t.id
       WHERE e.paciente_id = $1
         AND e.activo = true AND e.deleted_at IS NULL
         AND (e.password_expira IS NULL OR e.password_expira > NOW())
         AND e.descargas_count < e.descargas_max
       ORDER BY e.fecha_examen DESC`,
      [pacienteId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error al obtener exámenes del paciente:', error);
    next(error);
  }
};

exports.buscarPorRut = async (req, res, next) => {
  try {
    const { rut } = req.params;
    const rutNorm = rut.replace(/\./g, '').replace(/-/g, '').toUpperCase();
    const result = await db.query(
      'SELECT id, nombre, email, telefono FROM pacientes WHERE rut = $1',
      [rutNorm]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Paciente no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};