// The environment variables the server reads, all optional and read when it starts.
// src/lib/server/config-schema.ts turns them into the server's config and checks them.
import { defineEnvVars } from '@sveltejs/kit/env';

const optional = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
	ITTRACKS_CONFIG: optional,
	DATABASE_PATH: optional,
	ORIGIN: optional,
	PORT: optional,
	ALLOWED_HOSTS: optional,
	BODY_SIZE_LIMIT: optional
});
