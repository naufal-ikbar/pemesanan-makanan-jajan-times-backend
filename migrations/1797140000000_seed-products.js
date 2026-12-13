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
      category_id, name, description, price, production_type, is_available
    )
    SELECT categories.id, products.name, products.description, products.price,
      products.production_type, true
    FROM categories
    CROSS JOIN (VALUES
      ('Fudgy Brownies', 'Brownies lembut dengan rasa cokelat yang rich.', 3000, 'ready'),
      ('Mie Mentai', 'Mie gurih creamy dengan saus mentai.', 11000, 'ready'),
      ('Dimsum Keju', 'Dimsum hangat dengan isian keju yang gurih.', 10000, 'ready'),
      ('Chewy Dubai', 'Camilan manis dengan tekstur chewy.', 17000, 'ready')
    ) AS products(name, description, price, production_type)
    WHERE categories.name = 'Makanan'
      AND NOT EXISTS (
        SELECT 1 FROM products existing WHERE existing.name = products.name
      );
  `);
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
export const down = (pgm) => {
  pgm.sql(`
    DELETE FROM products
    WHERE name IN ('Fudgy Brownies', 'Mie Mentai', 'Dimsum Keju', 'Chewy Dubai')
      AND category_id = (SELECT id FROM categories WHERE name = 'Makanan');

    DELETE FROM categories
    WHERE name = 'Makanan'
      AND NOT EXISTS (
        SELECT 1 FROM products WHERE products.category_id = categories.id
      );
  `);
};
