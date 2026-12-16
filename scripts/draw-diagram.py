"""Draws docs/media/how-it-answers-{light,dark}.svg: the question graph as a transit map, in the app's colours."""
from pathlib import Path

W, H = 1200, 500
TRUNK = 300
LANES = [  # (y, colour key, label, sublabel)
    (70, 'senate', 'Bill record', 'GovInfo status file, Congress.gov'),
    (150, 'house', 'Every text version, compared', 'GovInfo bill XML'),
    (230, 'lobby', 'Lobbying and campaign money', 'lda.gov, FEC'),
]
TOPIC_Y = 420

THEMES = {
    'light': dict(bg='#f2f3f5', ink='#1b1f24', ink2='#49515d', trunk='#1b1f24', core='#ffffff',
                  senate='#003da5', house='#00843d', lobby='#ed8b00', topic='#7c878e', pres='#da291c'),
    'dark': dict(bg='#0d1117', ink='#e6edf3', ink2='#9da7b3', trunk='#c9d1d9', core='#0d1117',
                 senate='#4f8ff7', house='#2fbf71', lobby='#f5a623', topic='#8b949e', pres='#f0564a'),
}


def svg(t):
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" '
           f'aria-label="How PoliScope turns a question into a cited answer">',
           f'<rect width="{W}" height="{H}" rx="16" fill="{t["bg"]}"/>',
           '<g font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Helvetica, Arial, sans-serif">']
    line = lambda d, c: out.append(f'<path d="{d}" fill="none" stroke="{c}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>')
    stop = lambda x, y, c, r=11: out.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{t["core"]}" stroke="{c}" stroke-width="5"/>')
    def label(x, y, text, sub=None, anchor='middle', size=19):
        out.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" font-weight="700" fill="{t["ink"]}">{text}</text>')
        if sub:
            out.append(f'<text x="{x}" y="{y + 20}" text-anchor="{anchor}" font-size="15" fill="{t["ink2"]}">{sub}</text>')

    # Trunk in, fork, lanes, merge, trunk out.
    FORK, MERGE, WRITE, END = 250, 820, 975, 1140
    line(f'M 70 {TRUNK} H {FORK}', t['trunk'])
    for y, key, _, _ in LANES + [(TOPIC_Y, 'topic', '', '')]:
        line(f'M {FORK} {TRUNK} C 330 {TRUNK} 330 {y} 410 {y} H 680 C 760 {y} 760 {TRUNK} {MERGE} {TRUNK}', t[key])
    line(f'M {MERGE} {TRUNK} H {WRITE}', t['trunk'])
    line(f'M {WRITE} {TRUNK} H {END}', t['pres'])

    stop(70, TRUNK, t['trunk'])
    label(70, TRUNK + 46, 'Question', anchor='start')
    stop(FORK, TRUNK, t['trunk'], 15)
    label(FORK - 22, TRUNK - 48, 'Route it', 'one bill or a topic', anchor='end')
    for y, key, text, sub in LANES + [(TOPIC_Y, 'topic', 'Search 174,090 bills', 'keyword and meaning, fused')]:
        stop(420, y, t[key])
        label(446, y - 36, text, sub, anchor="start", size=18)
    stop(MERGE, TRUNK, t['trunk'], 15)
    label(MERGE + 18, TRUNK + 46, 'Numbered passages', 'each with its source', anchor='start')
    stop(WRITE, TRUNK, t['trunk'])
    label(WRITE, TRUNK - 50, 'Write, then check', 'every citation')
    out.append(f'<circle cx="{END}" cy="{TRUNK}" r="16" fill="{t["pres"]}"/>')
    label(END - 8, TRUNK + 46, 'Cited answer', anchor='middle')
    out.append('</g></svg>')
    return '\n'.join(out) + '\n'


for name, theme in THEMES.items():
    Path(f'docs/media/how-it-answers-{name}.svg').write_text(svg(theme))
