#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/69934fd6614604c485c925ba47802268f1ff956c5a723de75598da67c9f1ca30/contract';
import startContract from '../../snapshots/69934fd6614604c485c925ba47802268f1ff956c5a723de75598da67c9f1ca30/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e8e8782e29198b610e2c85d1724aa4ca2548bdf54579bfbdbba906b45f745911/contract';
import endContract from '../../snapshots/e8e8782e29198b610e2c85d1724aa4ca2548bdf54579bfbdbba906b45f745911/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'ProductImageCleanup',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lastAttemptAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('lastError', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lockedUntil', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('productId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('productImageId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('retryAttempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('storageDeleted', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('storagePath', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('workspaceId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ProductImageCleanup',
        constraint: 'ProductImageCleanup_storagePath_key',
        columns: ['storagePath'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductImageCleanup',
        index: 'ProductImageCleanup_workspaceId_productId_idx_c3971ba9',
        columns: ['workspaceId', 'productId'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
