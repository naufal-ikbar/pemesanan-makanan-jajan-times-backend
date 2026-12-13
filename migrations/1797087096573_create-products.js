/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('products', {
    id: 'id',
    category_id: {
      type: 'integer',
      notNull: true,
      references: 'categories(id)',
      onDelete: 'RESTRICT',
    },
    name: {
      type: 'varchar(150)',
      notNull: true,
    },
    description: {
      type: 'text',
    },
    price: {
      type: 'numeric(12,2)',
      notNull: true,
      default: 0,
      check: 'price >= 0',
    },
    image: {
      type: 'varchar(255)',
    },
    production_type: {
      type: 'varchar(20)',
      notNull: true,
      check: "production_type IN ('ready', 'by_order')",
    },
    is_customizable: {
      type: 'boolean',
      notNull: true,
      default: false,
    },
    is_available: {
      type: 'boolean',
      notNull: true,
      default: true,
    },
    created_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('CURRENT_TIMESTAMP'),
    },
    updated_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('CURRENT_TIMESTAMP'),
    },
  });

  pgm.createIndex('products', 'category_id', {
    name: 'idx_products_category_id',
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropTable('products');
};
