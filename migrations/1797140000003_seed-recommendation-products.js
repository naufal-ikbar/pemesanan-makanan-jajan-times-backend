/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
export const up = (pgm) => {
  pgm.sql(`
    INSERT INTO categories (name, description)
    VALUES ('Makanan', 'Pilihan camilan Jajan Times')
    ON CONFLICT (name) DO NOTHING;

    INSERT INTO products (
      category_id, name, description, price, production_type,
      is_customizable, is_available
    )
    SELECT categories.id, imported.name,
      'Produk dari API rekomendasi. Tetapkan harga dan aktifkan produk melalui dashboard admin sebelum dijual.',
      0, 'ready', false, false
    FROM categories
    CROSS JOIN (VALUES
      ('brownies kecil'),
      ('pangsit'),
      ('cheesecake'),
      ('cireng'),
      ('dubai'),
      ('banana pudding'),
      ('kebab'),
      ('dimsum'),
      ('miehuy'),
      ('mie mentai'),
      ('garlic'),
      ('sebring jaat'),
      ('dimsum mentai'),
      ('brulee'),
      ('brownies sedang'),
      ('mochi'),
      ('mangga'),
      ('mantan'),
      ('cheesecuit'),
      ('brownies custom'),
      ('brownies besar'),
      ('sago')
    ) AS imported(name)
    WHERE categories.name = 'Makanan'
      AND NOT EXISTS (
        SELECT 1
        FROM products existing
        WHERE LOWER(existing.name) = LOWER(imported.name)
      );
  `);
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
export const down = (pgm) => {
  pgm.sql(`
    DELETE FROM products
    WHERE description = 'Produk dari API rekomendasi. Tetapkan harga dan aktifkan produk melalui dashboard admin sebelum dijual.'
      AND price = 0
      AND is_available = false
      AND category_id = (SELECT id FROM categories WHERE name = 'Makanan');

    DELETE FROM categories
    WHERE name = 'Makanan'
      AND NOT EXISTS (
        SELECT 1 FROM products WHERE products.category_id = categories.id
      );
  `);
};
