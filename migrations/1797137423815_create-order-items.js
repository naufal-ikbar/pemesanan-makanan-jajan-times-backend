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
  pgm.createTable('order_items', {
    id: 'id',
    order_id: {
      type: 'integer',
      notNull: true,
      references: 'orders(id)',
      onDelete: 'CASCADE',
    },
    product_id: {
      type: 'integer',
      references: 'products(id)',
      onDelete: 'SET NULL',
    },
    product_name: {
      type: 'varchar(150)',
      notNull: true,
    },
    quantity: {
      type: 'integer',
      notNull: true,
      check: 'quantity > 0',
    },
    unit_price: {
      type: 'numeric(12,2)',
      notNull: true,
      check: 'unit_price >= 0',
    },
    subtotal: {
      type: 'numeric(12,2)',
      notNull: true,
      check: 'subtotal >= 0',
    },
    custom_note: {
      type: 'text',
    },
    created_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('CURRENT_TIMESTAMP'),
    },
  });

  pgm.createIndex('order_items', 'order_id', {
    name: 'idx_order_items_order_id',
  });

  pgm.createIndex('order_items', 'product_id', {
    name: 'idx_order_items_product_id',
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */


export const down = (pgm) => {
  pgm.dropTable('order_items');
};
