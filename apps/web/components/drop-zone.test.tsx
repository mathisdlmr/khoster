// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { DropZone } from './drop-zone';

afterEach(cleanup);

it('sends the chosen zip only once the user confirms', async () => {
  const onSend = vi.fn();
  render(<DropZone onSend={onSend} busy={false} sendLabel="Mettre à jour" />);
  const zip = new File(['zip'], 'site.zip', { type: 'application/zip' });
  await userEvent.upload(screen.getByLabelText(/Lâche ton zip ici/), zip);
  expect(screen.getByText('Le zip a bien été chargé')).toBeTruthy();
  expect(screen.getByText(/Clique à nouveau sur la zone/)).toBeTruthy();
  expect(onSend).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
  expect(onSend).toHaveBeenCalledWith(zip);
});
