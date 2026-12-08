(() => {
    const mount = document.querySelector('[data-student-location]');
    if (!mount) return;

    mount.innerHTML = `<fieldset class="student-location">
        <legend>Student location (optional)</legend>
        <div class="student-location-grid">
            <label>State / UT<select data-field="state"></select></label>
            <label>District<select data-field="district"></select></label>
            <label>Mandal / Sub-district<select data-field="area"></select></label>
            <label>Village / Town<select data-field="village"></select></label>
            <label data-manual hidden>Village / Town name<input maxlength="120" type="text"></label>
        </div>
        <p data-location-status role="status" hidden></p>
        <button data-retry type="button" hidden>Retry location list</button>
    </fieldset>`;

    const [state, district, area, village] = mount.querySelectorAll('select');
    const manual = mount.querySelector('[data-manual]');
    const name = manual.querySelector('input');
    const status = mount.querySelector('[data-location-status]');
    const retry = mount.querySelector('[data-retry]');
    const other = 'other';
    let directory;
    let controller;
    let savedLocation;
    let edited = false;
    let retryLoad;

    function message(value, action) {
        status.textContent = value;
        status.hidden = !value;
        retryLoad = action;
        retry.hidden = !action;
    }

    function options(select, placeholder, rows = [], disabled = false) {
        select.replaceChildren(new Option(placeholder, ''));
        for (const [code, label] of rows) select.add(new Option(label, code));
        select.disabled = disabled;
    }

    function showManual() {
        manual.hidden = village.value !== other;
        name.disabled = manual.hidden;
        name.required = !manual.hidden;
    }

    function resetVillage() {
        options(village, 'Choose a sub-district first', [], true);
        name.value = '';
        showManual();
    }

    function updateDistricts() {
        options(district, 'Select district', directory.districts.filter(row => row[2] === state.value), !state.value);
        updateAreas();
    }

    function updateAreas() {
        options(area, 'Select mandal / sub-district', directory.areas.filter(row => row[2] === district.value), !district.value);
        resetVillage();
        controller?.abort();
        message('');
    }

    async function loadVillages(preferred) {
        controller?.abort();
        resetVillage();
        if (!area.value) { message(''); return; }
        const request = new AbortController();
        controller = request;
        const selectedArea = area.value;
        message('Loading villages…');
        try {
            const response = await fetch('/api/locations/' + encodeURIComponent(selectedArea) + '/villages', { signal: request.signal });
            if (!response.ok) throw new Error('Location lookup failed');
            const rows = await response.json();
            if (request.signal.aborted) return;
            options(village, 'Select village / town', [...rows, [other, 'Other / Enter village or town']]);
            if (preferred) {
                village.value = preferred.villageCode && rows.some(row => row[0] === preferred.villageCode)
                    ? preferred.villageCode : other;
                name.value = preferred.village || '';
                showManual();
            }
            message('');
        } catch (error) {
            if (request.signal.aborted) return;
            options(village, 'Select village / town', [[other, 'Enter village or town']]);
            if (preferred) {
                village.value = other;
                name.value = preferred.village || '';
                showManual();
            }
            message('The village list could not load. You can enter the name.', () => loadVillages(preferred));
        }
    }

    function restore() {
        if (!directory || !savedLocation || edited) return;
        state.value = savedLocation.stateCode;
        updateDistricts();
        district.value = savedLocation.districtCode;
        updateAreas();
        area.value = savedLocation.areaCode;
        void loadVillages(savedLocation);
    }

    async function loadDirectory() {
        options(state, 'Loading states…', [], true);
        options(district, 'Choose a state first', [], true);
        options(area, 'Choose a district first', [], true);
        resetVillage();
        message('');
        try {
            const response = await fetch('/api/locations');
            if (!response.ok) throw new Error('Location lookup failed');
            directory = await response.json();
            options(state, 'Select state / UT', directory.states);
            restore();
        } catch {
            options(state, 'Location list unavailable', [], true);
            message('The location list could not load.', loadDirectory);
        }
    }

    state.addEventListener('change', () => { edited = true; updateDistricts(); });
    district.addEventListener('change', () => { edited = true; updateAreas(); });
    area.addEventListener('change', () => { edited = true; void loadVillages(); });
    village.addEventListener('change', () => { edited = true; showManual(); });
    name.addEventListener('input', () => { edited = true; });
    retry.addEventListener('click', () => retryLoad?.());

    window.studentLocation = {
        set(location) { savedLocation = location; edited = false; restore(); },
        value() {
            if (!edited) return undefined;
            if (!state.value) return null;
            if (!district.value || !area.value || !village.value || (village.value === other && !name.value.trim())) {
                throw new Error('Complete the location fields or clear the state selection.');
            }
            return {
                stateCode: state.value, districtCode: district.value, areaCode: area.value,
                ...(village.value === other ? { village: name.value.trim() } : { villageCode: village.value })
            };
        }
    };
    void loadDirectory();
})();
