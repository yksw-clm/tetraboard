CREATE INDEX open_rooms_lobby ON open_rooms (listed, status, updated_at);
DROP INDEX open_rooms_for_lobby;
