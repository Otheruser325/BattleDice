import { ArenaMultiplayerClient } from './ArenaMultiplayerClient';
import { MultiplayerStore } from './MultiplayerStore';

const client = new ArenaMultiplayerClient();

export const multiplayerSession = new MultiplayerStore(client);
