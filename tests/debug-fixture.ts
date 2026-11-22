import type {Screen} from 'e2e';

export function openConversationSettings(screen: Screen) {
  return screen.getByText('Conversation settings & details', {exact: true}).click();
}

export async function enableDebugMode(screen: Screen) {
  await openConversationSettings(screen);
  await screen.getByRole('checkbox', {name: 'Debug mode', exact: true}).check();
}
