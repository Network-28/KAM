import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsPage from '../SettingsPage.jsx';
import { useTheme } from '../../theme/ThemeProvider.jsx';

vi.mock('../../theme/ThemeProvider.jsx', () => ({
  useTheme: vi.fn(),
}));

vi.mock('../../hooks/AuthProvider.jsx', () => ({
  useAuth: () => ({
    refresh: vi.fn().mockResolvedValue({
      mode: 'builtin',
      enabled: false,
      authenticated: true,
    }),
  }),
}));

const renderSettings = (tab) =>
  render(
    <MemoryRouter initialEntries={[tab ? `/settings?tab=${tab}` : '/settings']}>
      <SettingsPage />
    </MemoryRouter>
  );

describe('SettingsPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          ok: true,
          checks: [],
          assetMappings: [],
          collectionPaths: [],
        }),
    });
  });

  it('renders plex libraries and enables bulk actions after selection', () => {
    const mockSave = vi.fn().mockResolvedValue({});
    const mockRefresh = vi.fn().mockResolvedValue([]);
    const mockRefreshExclusions = vi.fn().mockResolvedValue([]);
    const updateSettings = vi.fn();
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: 'token',
      autoApplyToPlex: false,
      savedSettings: {
        plexUrl: 'http://plex.local',
        plexToken: 'token',
        autoApplyToPlex: false,
      },
      libraryMappings: [
        { library: 'Movies', assetPath: '/assets/Movies', collectionsPath: '' },
      ],
      savedLibraryMappings: [
        { library: 'Movies', assetPath: '/assets/Movies', collectionsPath: '' },
      ],
      libraries: [
        { name: 'Movies', type: 'movie', key: '1', assetPath: '/assets/Movies', collectionsPath: '' },
        { name: 'TV Shows', type: 'show', key: '2', assetPath: '', collectionsPath: '' },
      ],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings,
      saveSettings: mockSave,
      revertSettings: vi.fn(),
      refreshLibraries: mockRefresh,
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: mockRefreshExclusions,
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    renderSettings('libraries');

    expect(screen.getByRole('heading', { name: /Plex Libraries/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Movies' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Plex' }));
    fireEvent.click(
      screen.getByLabelText(/Send artwork to Plex automatically after uploads/)
    );
    expect(updateSettings).toHaveBeenCalledWith({ autoApplyToPlex: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Libraries' }));
    const bulkButton = screen.getByRole('button', { name: /Set asset folder for selected/i });
    expect(bulkButton).toBeDisabled();

    const moviesCheckbox = screen.getByLabelText('Select Movies');
    fireEvent.click(moviesCheckbox);
    expect(moviesCheckbox).toBeChecked();
    expect(bulkButton).not.toBeDisabled();

    expect(screen.getByRole('button', { name: /Revert/i })).toBeDisabled();
  });

  it('shows the setup health check report', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          ok: true,
          checks: [
            {
              key: 'plex',
              label: 'Plex connection',
              status: 'ok',
              detail: 'Connected.',
              path: '',
            },
          ],
          assetMappings: [
            {
              key: 'asset-mapping',
              label: 'Movies assets',
              library: 'Movies',
              status: 'ok',
              detail: 'Path is visible and writable.',
              path: '/assets/Movies',
            },
          ],
          collectionPaths: [],
        }),
    });
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: 'token',
      savedSettings: { plexUrl: 'http://plex.local', plexToken: 'token' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Plex connection')).toBeInTheDocument();
    expect(screen.getByText('/assets/Movies')).toBeInTheDocument();
  });

  it('surfaces library errors in the status message', () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: 'Unable to load libraries',
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load libraries');
  });

  it('lets users select reverse proxy authentication', () => {
    const updateSettings = vi.fn();
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      authMode: 'builtin',
      authUsername: 'admin',
      authPassword: 'secret',
      savedSettings: {
        plexUrl: '',
        plexToken: '',
        authMode: 'builtin',
        authUsername: 'admin',
        authPassword: 'secret',
      },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings,
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    renderSettings('login');

    fireEvent.click(screen.getByRole('radio', { name: 'Reverse proxy auth' }));

    expect(updateSettings).toHaveBeenCalledWith({ authMode: 'reverse_proxy' });

    fireEvent.change(screen.getByLabelText('Login username'), {
      target: { value: 'new-admin' },
    });
    expect(updateSettings).toHaveBeenCalledWith({ authUsername: 'new-admin' });
  });

  it('hides the password field in reverse proxy authentication mode', () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      authMode: 'reverse_proxy',
      authUsername: 'admin',
      authPassword: 'stored-password',
      savedSettings: {
        plexUrl: '',
        plexToken: '',
        authMode: 'reverse_proxy',
        authUsername: 'admin',
        authPassword: 'stored-password',
      },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    renderSettings('login');

    expect(screen.getByRole('radio', { name: 'Reverse proxy auth' })).toBeChecked();
    expect(screen.queryByLabelText('Login username')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Login password')).not.toBeInTheDocument();
    expect(screen.getByText('KAM will skip built-in login and trust the upstream proxy.')).toBeInTheDocument();
  });

  it('invokes refreshLibraries and reports success when refreshing', async () => {
    const mockRefresh = vi.fn().mockResolvedValue([]);
    const mockRefreshExclusions = vi.fn().mockResolvedValue([]);
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: 'token',
      savedSettings: { plexUrl: 'http://plex.local', plexToken: 'token' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn().mockResolvedValue({}),
      revertSettings: vi.fn(),
      refreshLibraries: mockRefresh,
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: mockRefreshExclusions,
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    renderSettings('libraries');

    const refreshButton = screen.getByRole('button', { name: /Refresh libraries/i });
    fireEvent.click(refreshButton);

    expect(mockRefresh).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Plex libraries refreshed.');
  });

  it('prevents refreshing libraries when Plex credentials are missing', async () => {
    const mockRefresh = vi.fn();
    const mockRefreshExclusions = vi.fn();
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [
        { name: 'Movies', type: 'movie', key: '1', assetPath: '/assets/Movies', collectionsPath: '' },
      ],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: mockRefresh,
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: mockRefreshExclusions,
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    renderSettings('libraries');

    const refreshButton = screen.getByRole('button', { name: /Refresh libraries/i });
    expect(refreshButton).toBeDisabled();

    fireEvent.click(refreshButton);

    expect(mockRefresh).not.toHaveBeenCalled();
    expect(
      await screen.findByText(
        'Enter your Plex URL and token, then save and refresh to load Plex libraries.'
      )
    ).toBeInTheDocument();
  });

  it('shows loading status when settings are loading', async () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: true,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Loading settings…');
  });

  it('shows saving status while persisting changes', async () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: true,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: true,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Saving settings…');
  });

  it('saves changes from the save bar on any tab', async () => {
    const mockSave = vi.fn().mockResolvedValue({});
    const mockRevert = vi.fn();
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'light',
      plexUrl: 'http://plex.local',
      plexToken: 'token',
      savedSettings: { plexUrl: 'http://plex.local', plexToken: 'token' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: true,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: mockSave,
      revertSettings: mockRevert,
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const saveButtons = screen.getAllByRole('button', { name: /Save Changes/i });
    expect(saveButtons).toHaveLength(1);

    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(mockSave).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Libraries' }));
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(mockSave).toHaveBeenCalledTimes(2);
    });
  });

  it('allows clearing asset folders through the modal', async () => {
    const mockSetLibraryMappings = vi.fn();
    const mockRefresh = vi.fn().mockResolvedValue([]);
    global.fetch.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ folders: [] }),
      })
    );

    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: 'token',
      savedSettings: { plexUrl: 'http://plex.local', plexToken: 'token' },
      libraryMappings: [
        { library: 'Movies', assetPath: '/assets/Movies', collectionsPath: '/collections/Movies' },
      ],
      savedLibraryMappings: [
        { library: 'Movies', assetPath: '/assets/Movies', collectionsPath: '/collections/Movies' },
      ],
      libraries: [
        {
          name: 'Movies',
          type: 'movie',
          key: '1',
          assetPath: '/assets/Movies',
          collectionsPath: '/collections/Movies',
        },
      ],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: mockRefresh,
      setLibraryMappings: mockSetLibraryMappings,
    });

    renderSettings('libraries');

    const openModalButton = screen.getByRole('button', { name: 'Set asset folder for Movies' });
    fireEvent.click(openModalButton);

    const clearButton = await screen.findByRole('button', { name: 'Clear asset folder' });
    expect(clearButton).not.toBeDisabled();

    fireEvent.click(clearButton);

    await waitFor(() => {
      expect(mockSetLibraryMappings).toHaveBeenCalledWith(['Movies'], {
        assetPath: '',
        collectionsPath: '',
      });
    });

    expect(await screen.findByRole('status')).toHaveTextContent('Cleared mapping for Movies.');
  });

  it('clears transient info statuses after loading completes', async () => {
    const state = {
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: true,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
    };

    useTheme.mockImplementation(() => state);

    const { rerender } = render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('status')).toHaveTextContent('Loading Plex libraries…');

    state.librariesLoading = false;

    rerender(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  it('displays success status after saving changes', async () => {
    const mockSave = vi.fn().mockResolvedValue({});
    useTheme.mockReturnValue({
      theme: 'light',
      savedTheme: 'dark',
      plexUrl: '',
      plexToken: '',
      savedSettings: { plexUrl: '', plexToken: '' },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: true,
      hasUnsavedChanges: true,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: mockSave,
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const saveButton = screen.getAllByRole('button', { name: /Save Changes/i })[0];
    fireEvent.click(saveButton);

    expect(mockSave).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Settings saved successfully.');
  });

  it('shows saved secrets as saved without their values', () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: '',
      autoApplyToPlex: false,
      authMode: 'builtin',
      authUsername: 'admin',
      authPassword: '',
      savedSettings: {
        plexUrl: 'http://plex.local',
        plexTokenSet: true,
        autoApplyToPlex: false,
        authMode: 'builtin',
        authUsername: 'admin',
        authPasswordSet: true,
      },
      libraryMappings: [],
      savedLibraryMappings: [],
      libraries: [],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: false,
      hasUnsavedChanges: false,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn().mockResolvedValue([]),
      setLibraryMappings: vi.fn(),
      exclusions: [],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn().mockResolvedValue([]),
      includeItem: vi.fn(),
      excludeItem: vi.fn(),
      isItemExcluded: vi.fn(() => false),
    });

    const { container } = renderSettings('plex');

    const token = container.querySelector('input[name="plexToken"]');
    expect(token).toHaveValue('');
    expect(token).toHaveAttribute('placeholder', 'Saved (type a new one to change it)');

    fireEvent.click(screen.getByRole('tab', { name: 'Login' }));
    const password = container.querySelector('input[name="authPassword"]');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('placeholder', 'Saved (type a new one to change it)');
    expect(
      screen.getByText('Login is currently enabled. Save changes to update the username or password.')
    ).toBeInTheDocument();
  });

  it('shows one section at a time and switches with the tabs', () => {
    useTheme.mockReturnValue({
      theme: 'dark',
      savedTheme: 'dark',
      plexUrl: 'http://plex.local',
      plexToken: '',
      savedSettings: { plexUrl: 'http://plex.local', plexTokenSet: true },
      libraryMappings: [{ library: 'Movies', assetPath: '/assets/Movies2', collectionsPath: '' }],
      savedLibraryMappings: [{ library: 'Movies', assetPath: '/assets/Movies', collectionsPath: '' }],
      libraries: [{ name: 'Movies', type: 'movie', key: '1', assetPath: '/assets/Movies', collectionsPath: '' }],
      librariesLoading: false,
      librariesError: null,
      loading: false,
      saving: false,
      error: null,
      libraryMappingsDirty: true,
      hasUnsavedChanges: true,
      applyTheme: vi.fn(),
      updateSettings: vi.fn(),
      saveSettings: vi.fn(),
      revertSettings: vi.fn(),
      refreshLibraries: vi.fn(),
      setLibraryMappings: vi.fn(),
      exclusions: [{ library: 'Movies', ratingKey: '9', type: 'movie', title: 'Hidden Film' }],
      exclusionsLoading: false,
      exclusionsError: null,
      refreshExclusions: vi.fn(),
      includeItem: vi.fn(),
    });

    renderSettings();

    expect(screen.getByRole('tab', { name: /Overview/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Setup Check' })).toBeInTheDocument();
    expect(screen.queryByText('Hidden Film')).not.toBeInTheDocument();
    expect(screen.getByLabelText('1 unsaved')).toBeInTheDocument();
    expect(screen.getByText('You have unsaved changes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Exclusions/ }));
    expect(screen.getByText('Hidden Film')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Setup Check' })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('tab', { name: /Exclusions/ }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Appearance' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();

    fireEvent.click(screen.getByRole('tab', { name: /Libraries/ }));
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.getByText('/assets/Movies2')).toBeInTheDocument();
  });
});
