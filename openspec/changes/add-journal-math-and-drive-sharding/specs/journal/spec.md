## ADDED Requirements

### Requirement: Mathematical notation in Journal Markdown
The Journal SHALL render inline and display LaTeX in its normal preview, side-by-side preview and print output while preserving the source used for editing, persistence and search.

#### Scenario: Inline and display equations
- **WHEN** an entry combines Japanese prose, inline math and a multi-line display formula
- **THEN** all three surfaces typeset the expressions in the intended positions, including after an offline reload of an installed app with its required assets cached.

#### Scenario: Literal and invalid input
- **WHEN** the entry includes code spans, fenced or indented code, escaped dollar signs, ordinary currency or malformed TeX
- **THEN** literal examples and currency remain readable, invalid formulas retain their source, and the rest of the entry renders.

#### Scenario: Preserve the sanitizer boundary
- **WHEN** the same entry includes raw HTML or unsupported math commands
- **THEN** raw markup is subject to the existing sanitizer and formulas cannot load remote resources or execute commands in the browser. If safe Markdown rendering is unavailable, the entry is displayed as literal text.
