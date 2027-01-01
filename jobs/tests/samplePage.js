// Invented songs in the same page structure as a Melon day chart.

export function sampleSongs(count = 100) {
  return Array.from({ length: count }, (_, index) => ({
    rank: index + 1,
    songNumber: String(1000 + index),
    title: `Paper Lantern ${index + 1}`,
    artists: ["The Tin Kites"],
    album: "Attic Lights",
    art: `https://cdnimg.melon.co.kr/cm2/album/images/${1000 + index}_500.jpg`,
    movement: { type: "same" },
  }));
}

export function samplePage(songs = sampleSongs(), date = "2026.12.27") {
  const rows = songs.map((song, index) => row(song, index < 50 ? "lst50" : "lst100")).join("\n");
  return `<!doctype html><html><body>
    <div class="calendar_prid">
      <span class="yyyymmdd">
        <span class="year">${date}</span>
      </span>
      <span class="hhmm"><span class="hour">국내종합</span></span>
    </div>
    <table><tbody>${rows}</tbody></table>
  </body></html>`;
}

function row(song, className) {
  const links = song.artistText ?? song.artists.map((name) => `<a href="/artist/1">${name}</a>`).join(", ");
  const number = song.unplayable ? "" : ` data-song-no="${song.songNumber}"`;
  return `<tr class="${className}" id="${className}"${number}>
    <td><div class="wrap t_right"><input type="checkbox" name="input_check" value="${song.songNumber}"${song.unplayable ? " disabled" : ""}></div></td>
    <td><div class="wrap t_center"><span class="rank ">${song.rank}</span><span class="none">위</span></div></td>
    <td><div class="wrap">${movement(song.movement)}</div></td>
    <td><div class="wrap"><a class="image_typeAll" href="/album/1">${song.art ? `<img src="${song.art}" alt=""/>` : ""}</a></div></td>
    <td><div class="wrap_song_info">
      <div class="ellipsis rank01"><span>
        ${song.unplayable ? `<span class="disabled">${song.title}</span>` : `<a href="javascript:void(0)">${song.title}</a>`}
      </span></div><br>
      <div class="ellipsis rank02">${links}<span class="checkEllipsis" style="display:none">${links}</span></div>
    </div></td>
    <td><div class="wrap_song_info"><div class="ellipsis rank03">${song.album ? `<a href="/album/1">${song.album}</a>` : ""}</div></div></td>
  </tr>`;
}

function movement({ type, by }) {
  if (type === "new") {
    return `<span class="rank_wrap"><span class="bullet_icons rank_new"><span class="none">순위 진입</span></span></span>`;
  }
  const icon = type === "same" ? "static" : type;
  const number = type === "same" ? `<span class="none">0</span>` : `<span class="${type}">${by}</span>`;
  return `<span class="rank_wrap"><span class="bullet_icons rank_${icon}"><span class="none">순위</span></span>${number}</span>`;
}
