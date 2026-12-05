import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { DeleteAccountDialog, DELETE_CONFIRMATION_PHRASE } from '@/features/settings/ui/DeleteAccountDialog';

describe('OAuth account deletion dialog', () => {
  it('does not ask for a password and submits an empty password with the confirmation phrase', async () => {
    const onConfirm = jest.fn();
    const view = await render(
      <ThemeProvider>
        <DeleteAccountDialog
          visible
          passwordRequired={false}
          onConfirm={onConfirm}
          onCancel={jest.fn()}
        />
      </ThemeProvider>,
    );

    expect(view.queryByText('Mevcut Parola')).toBeNull();
    const phraseInput = view.getByLabelText('Hesap Silme Onay İfadesi');
    await fireEvent.changeText(phraseInput, DELETE_CONFIRMATION_PHRASE);
    await fireEvent.press(view.getByRole('button', { name: 'Silme Talebi Gönder' }));

    expect(onConfirm).toHaveBeenCalledWith({
      reauthTokenOrPassword: '',
      confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
    });
  });
});
