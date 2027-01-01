import { Migrator, sql } from "kysely";
import type { MigrationProvider, Kysely } from "kysely";
import {
  checkMigrationFloor,
  MIGRATION_FLOOR,
  recordMigrationRelease,
  type StoreMigrationState,
} from "../migration-floor.js";
import { yieldToMain } from "../../shared/utils.js";
import { StartupYield } from "../kysely/startup-yield.js";
import type { MigrationResult } from "./types.js";

export const REACTOR_SCHEMA = "reactor";
import * as migration001 from "./001_create_operation_table.js";
import * as migration002 from "./002_create_keyframe_table.js";
import * as migration003 from "./003_create_document_table.js";
import * as migration004 from "./004_create_document_relationship_table.js";
import * as migration005 from "./005_create_indexer_state_table.js";
import * as migration006 from "./006_create_document_snapshot_table.js";
import * as migration007 from "./007_create_slug_mapping_table.js";
import * as migration008 from "./008_create_view_state_table.js";
import * as migration009 from "./009_create_operation_index_tables.js";
import * as migration010 from "./010_create_sync_tables.js";
import * as migration011 from "./011_add_cursor_type_column.js";
import * as migration012 from "./012_add_source_remote_column.js";
import * as migration013 from "./013_create_sync_dead_letters_table.js";
import * as migration014 from "./014_create_processor_cursor_table.js";
import * as migration015 from "./015_add_operation_denied_reason.js";
import * as migration016 from "./016_add_dead_letter_error_type.js";
import * as migration017 from "./017_create_group_references.js";
import * as migration018 from "./018_add_sync_remote_bound_address.js";
import * as migration019 from "./019_require_action_id.js";
import * as migration020 from "./020_add_snapshot_operation_ordinal.js";
import * as migration021 from "./021_add_sync_remote_peer.js";
import * as migration022 from "./022_create_sync_holds.js";
import * as migration023 from "./023_index_created_protocol_versions.js";
import * as migration024 from "./024_create_document_purges.js";
import * as migration025 from "./025_create_sync_received_markers.js";
import * as migration026 from "./026_create_sync_purge_refusals.js";
import * as migration027 from "./027_add_sync_remote_persistence.js";
import * as migration028 from "./028_create_write_identity.js";
import * as migration029 from "./029_create_permission_tables.js";
import * as migration030 from "./030_index_operation_retracts.js";
import * as migration031 from "./031_index_created_model_protocol_versions.js";
import * as migration032 from "./032_create_migration_release.js";

import * as migration033 from "./033_create_model_indexes.js";

import * as migration034 from "./034_create_index_barrier.js";
import * as migration035 from "./035_create_index_providers.js";
import * as migration036 from "./036_create_index_history.js";
import * as migration037 from "./037_create_index_candidates.js";
import * as migration038 from "./038_create_index_erasure.js";
import * as migration039 from "./039_create_index_selector_revisions.js";
import * as migration040 from "./040_create_index_comparison.js";
import * as migration041 from "./041_create_index_recovery.js";
import * as migration042 from "./042_create_index_extension_replacement.js";
import * as migration043 from "./043_require_index_writer.js";
import * as migration044 from "./044_create_index_local_partition.js";

const migrations = {
  "001_create_operation_table": migration001,
  "002_create_keyframe_table": migration002,
  "003_create_document_table": migration003,
  "004_create_document_relationship_table": migration004,
  "005_create_indexer_state_table": migration005,
  "006_create_document_snapshot_table": migration006,
  "007_create_slug_mapping_table": migration007,
  "008_create_view_state_table": migration008,
  "009_create_operation_index_tables": migration009,
  "010_create_sync_tables": migration010,
  "011_add_cursor_type_column": migration011,
  "012_add_source_remote_column": migration012,
  "013_create_sync_dead_letters_table": migration013,
  "014_create_processor_cursor_table": migration014,
  "015_add_operation_denied_reason": migration015,
  "016_add_dead_letter_error_type": migration016,
  "017_create_group_references": migration017,
  "018_add_sync_remote_bound_address": migration018,
  "019_require_action_id": migration019,
  "020_add_snapshot_operation_ordinal": migration020,
  "021_add_sync_remote_peer": migration021,
  "022_create_sync_holds": migration022,
  "023_index_created_protocol_versions": migration023,
  "024_create_document_purges": migration024,
  "025_create_sync_received_markers": migration025,
  "026_create_sync_purge_refusals": migration026,
  "027_add_sync_remote_persistence": migration027,
  "028_create_write_identity": migration028,
  "029_create_permission_tables": migration029,
  "030_index_operation_retracts": migration030,
  "031_index_created_model_protocol_versions": migration031,
  "032_create_migration_release": migration032,
  "033_create_model_indexes": migration033,
  "034_create_index_barrier": migration034,
  "035_create_index_providers": migration035,
  "036_create_index_history": migration036,
  "037_create_index_candidates": migration037,
  "038_create_index_erasure": migration038,
  "039_create_index_selector_revisions": migration039,
  "040_create_index_comparison": migration040,
  "041_create_index_recovery": migration041,
  "042_create_index_extension_replacement": migration042,
  "043_require_index_writer": migration043,
  "044_create_index_local_partition": migration044,
};

class ProgrammaticMigrationProvider implements MigrationProvider {
  getMigrations() {
    return Promise.resolve(migrations);
  }
}

/**
 * Applies every pending migration, or every one up to and including `upTo`.
 *
 * The bound exists so a test can reach the schema a data migration is written
 * against, populate it, and then migrate across the migration under test.
 *
 * A store below `floor` is refused before anything is changed, with a
 * `MigrationFloorError`. An empty store has nothing to migrate, so it is
 * recorded at this release as soon as its schema exists.
 *
 * With PGlite all application queries must share this Kysely connection
 * provider. Raw client queries and transactions from independent drivers
 * are outside its queue and can join the migration transaction.
 */
export async function runMigrations(
  db: Kysely<any>,
  schema: string = REACTOR_SCHEMA,
  upTo?: string,
  floor: string = MIGRATION_FLOOR,
): Promise<MigrationResult> {
  let store: StoreMigrationState;
  try {
    db = db.withPlugin(new StartupYield());
    store = await checkMigrationFloor(db, schema, floor);
  } catch (error) {
    return {
      success: false,
      migrationsExecuted: [],
      error:
        error instanceof Error
          ? error
          : new Error("Failed to check the migration floor"),
    };
  }

  try {
    await sql`CREATE SCHEMA IF NOT EXISTS ${sql.id(schema)}`.execute(db);
  } catch (error) {
    return {
      success: false,
      migrationsExecuted: [],
      error:
        error instanceof Error ? error : new Error("Failed to create schema"),
    };
  }

  // Kysely removes plugins during migration-table introspection.
  await yieldToMain();
  const migrator = new Migrator({
    db: db.withSchema(schema),
    provider: new ProgrammaticMigrationProvider(),
    migrationTableSchema: schema,
  });

  let error: unknown;
  let results: Awaited<ReturnType<typeof migrator.migrateToLatest>>["results"];
  try {
    const result = upTo
      ? await migrator.migrateTo(upTo)
      : await migrator.migrateToLatest();
    error = result.error;
    results = result.results;
  } catch (e) {
    error = e;
    results = [];
  }

  const migrationsExecuted =
    results?.map((result) => result.migrationName) ?? [];

  if (error) {
    return {
      success: false,
      migrationsExecuted,
      error:
        error instanceof Error ? error : new Error("Unknown migration error"),
    };
  }

  if (store.empty) {
    try {
      await recordMigrationRelease(db, schema);
    } catch (e) {
      return {
        success: false,
        migrationsExecuted,
        error:
          e instanceof Error
            ? e
            : new Error("Failed to record the migration release"),
      };
    }
  }

  return {
    success: true,
    migrationsExecuted,
  };
}

export async function getMigrationStatus(
  db: Kysely<any>,
  schema: string = REACTOR_SCHEMA,
) {
  const migrator = new Migrator({
    db: db.withSchema(schema),
    provider: new ProgrammaticMigrationProvider(),
    migrationTableSchema: schema,
  });

  return await migrator.getMigrations();
}
