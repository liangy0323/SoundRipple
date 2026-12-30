/** 每次注册先写入唯一标记和授权。只有用户验收后才产生可选的声音版本。 */
export const versionThree = `
CREATE TABLE voice_clones (
 id TEXT PRIMARY KEY,
 source_id TEXT REFERENCES assets(id),
 sample_id TEXT REFERENCES assets(id),
 cleanup TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(cleanup)),
 journal TEXT NOT NULL CHECK(json_valid(journal))
) STRICT;
PRAGMA user_version = 3;
`;
