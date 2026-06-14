const db = require('../config/database');
const logger = require('../config/logger');

// Obtener todas las alertas (para admin)
exports.getAlertas = async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM alertas ORDER BY created_at DESC');
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error al obtener alertas:', error);
    next(error);
  }
};

// Obtener alertas activas (para el frontend público)
exports.getAlertasActivas = async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT * FROM alertas 
       WHERE activo = true 
         AND (fecha_fin IS NULL OR fecha_fin > NOW())
       ORDER BY created_at DESC`
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    logger.error('Error al obtener alertas activas:', error);
    next(error);
  }
};

// Crear una alerta
exports.createAlerta = async (req, res, next) => {
  try {
    const { titulo, descripcion, fecha_inicio, fecha_fin, activo, icono } = req.body;
    if (!titulo || !descripcion) {
      return res.status(400).json({ success: false, message: 'Título y descripción son requeridos' });
    }
    const result = await db.query(
      `INSERT INTO alertas (titulo, descripcion, fecha_inicio, fecha_fin, activo, icono)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [titulo, descripcion, fecha_inicio || new Date(), fecha_fin || null, activo !== undefined ? activo : true, icono || '⚠️']
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al crear alerta:', error);
    next(error);
  }
};

// Actualizar una alerta
exports.updateAlerta = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { titulo, descripcion, fecha_inicio, fecha_fin, activo, icono } = req.body;
    const result = await db.query(
      `UPDATE alertas 
       SET titulo = $1, descripcion = $2, fecha_inicio = $3, fecha_fin = $4, activo = $5, icono = $6, updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [titulo, descripcion, fecha_inicio, fecha_fin, activo, icono, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Alerta no encontrada' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error al actualizar alerta:', error);
    next(error);
  }
};

// Eliminar alerta
exports.deleteAlerta = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM alertas WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Alerta no encontrada' });
    }
    res.json({ success: true, message: 'Alerta eliminada' });
  } catch (error) {
    logger.error('Error al eliminar alerta:', error);
    next(error);
  }
};