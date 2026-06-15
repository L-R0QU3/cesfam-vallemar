const db = require('../config/database');
const logger = require('../config/logger');

exports.getNoticias = async (req, res, next) => {
  try {
    const { limit = 10, page = 1, categoria, estado } = req.query;
    const offset = (page - 1) * limit;
    let query = 'SELECT * FROM noticias WHERE 1=1';
    const params = [];
    if (categoria) {
      query += ' AND categoria = $' + (params.length + 1);
      params.push(categoria);
    }
    if (estado) {
      query += ' AND estado = $' + (params.length + 1);
      params.push(estado);
    }
    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
    params.push(limit, offset);
    const result = await db.query(query, params);
    const totalResult = await db.query('SELECT COUNT(*) FROM noticias');
    res.json({
      success: true,
      data: result.rows,
      pagination: {
        total: parseInt(totalResult.rows[0].count),
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) { next(error); }
};

exports.getNoticiaById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('SELECT * FROM noticias WHERE id = $1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
};

exports.createNoticia = async (req, res, next) => {
  try {
    const { titulo, contenido, estado = 'borrador', categoria } = req.body;
    let imagenes = [];
    if (req.files && req.files.length) {
      imagenes = req.files.map(f => `/uploads/noticias/${f.filename}`);
    }
    const result = await db.query(
      `INSERT INTO noticias (titulo, contenido, estado, categoria, imagenes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [titulo, contenido, estado, categoria, imagenes]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    logger.error('Error en createNoticia:', error);
    next(error);
  }
};

exports.updateNoticia = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { titulo, contenido, estado, categoria, imagenes_existentes } = req.body;
    let imagenes = imagenes_existentes ? JSON.parse(imagenes_existentes) : [];
    if (req.files && req.files.length) {
      const nuevas = req.files.map(f => `/uploads/noticias/${f.filename}`);
      imagenes = [...imagenes, ...nuevas];
      if (imagenes.length > 5) imagenes = imagenes.slice(0, 5);
    }
    const result = await db.query(
      `UPDATE noticias 
       SET titulo = $1, contenido = $2, estado = $3, categoria = $4, imagenes = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [titulo, contenido, estado, categoria, imagenes, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
};

exports.deleteNoticia = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM noticias WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Noticia no encontrada' });
    res.json({ success: true, message: 'Noticia eliminada' });
  } catch (error) { next(error); }
};