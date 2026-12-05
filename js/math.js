/* 손실함수와 오차역전파의 유도. 신경망 전용 약속 기호를 쓰지 않고
   편미분과 연쇄법칙만으로 끝까지 전개한다. */
(function (root) {
'use strict';
const T = (t)       => `<span data-tex="${t.replace(/"/g,'&quot;')}"></span>`;
const D = (t)       => `<div class="eq" data-tex="${t.replace(/"/g,'&quot;')}" data-d="1"></div>`;

root.PROOF = `
<h4>1. 기호 정하기</h4>
<p>층의 크기를 ${T('n_0=320,\\; n_1=24,\\; n_2=24,\\; n_3=10')} 이라 두고, 입력을 ${T('a^{(0)}=x\\in\\mathbb{R}^{320}')} 라 쓴다.
${T('l=1,2,3')} 에 대하여 가중치 행렬 ${T('W^{(l)}\\in\\mathbb{R}^{n_l\\times n_{l-1}}')}, 편향 ${T('b^{(l)}\\in\\mathbb{R}^{n_l}')} 을 두고</p>
${D('z^{(l)}_j=\\sum_{i=1}^{n_{l-1}}W^{(l)}_{ji}a^{(l-1)}_i+b^{(l)}_j,\\qquad a^{(l)}_j=\\sigma\\!\\left(z^{(l)}_j\\right)')}
<p>로 정의한다. 여기서 ${T('\\sigma(t)=\\dfrac{1}{1+e^{-t}}')} 이다. 정답은 ${T('y\\in\\{0,1\\}^{10}')} 이며 해당 숫자의 자리만 1이다.</p>

<h4>2. 손실함수</h4>
<p>표본 하나에 대한 손실을 제곱오차의 절반으로 둔다. 절반을 붙이는 이유는 미분했을 때 계수 2가 사라져 식이 깔끔해지기 때문이고, 최솟값의 위치는 상수배에 영향받지 않으므로 무엇을 최소화하는지는 달라지지 않는다.</p>
${D('L=\\frac{1}{2}\\sum_{k=1}^{10}\\left(a^{(3)}_k-y_k\\right)^{2}')}
<p>표본이 ${T('N')} 개일 때 실제로 줄이려는 양은 그 평균이다.</p>
${D('J=\\frac{1}{N}\\sum_{n=1}^{N}L^{(n)}')}

<h4>3. 시그모이드의 도함수</h4>
<p>이후 모든 계산에 쓰이므로 먼저 구한다. ${T('\\sigma(t)=(1+e^{-t})^{-1}')} 이므로 연쇄법칙에 의해</p>
${D('\\sigma\'(t)=-(1+e^{-t})^{-2}\\cdot(-e^{-t})=\\frac{e^{-t}}{(1+e^{-t})^{2}}')}
<p>한편 ${T('\\dfrac{e^{-t}}{1+e^{-t}}=\\dfrac{(1+e^{-t})-1}{1+e^{-t}}=1-\\sigma(t)')} 이므로</p>
${D('\\sigma\'(t)=\\sigma(t)\\bigl(1-\\sigma(t)\\bigr)')}
<p>즉 ${T('a=\\sigma(z)')} 를 이미 구해 두었다면 도함수는 ${T('a(1-a)')} 로 곧바로 얻어진다. 또한 ${T('a(1-a)\\le\\frac14')} 이고 등호는 ${T('a=\\tfrac12')} 에서 성립한다.</p>

<h4>4. 한 층의 미분 — 왜 거꾸로 가야 하는가</h4>
<p>구하려는 것은 ${T('\\partial L/\\partial W^{(l)}_{ji}')} 와 ${T('\\partial L/\\partial b^{(l)}_j')} 이다. 그런데 ${T('W^{(l)}_{ji}')} 는 오직 ${T('z^{(l)}_j')} 를 통해서만 ${T('L')} 에 영향을 준다. 그러므로 연쇄법칙에 의해</p>
${D('\\frac{\\partial L}{\\partial W^{(l)}_{ji}}=\\frac{\\partial L}{\\partial z^{(l)}_j}\\cdot\\frac{\\partial z^{(l)}_j}{\\partial W^{(l)}_{ji}}=\\frac{\\partial L}{\\partial z^{(l)}_j}\\,a^{(l-1)}_i,\\qquad\\frac{\\partial L}{\\partial b^{(l)}_j}=\\frac{\\partial L}{\\partial z^{(l)}_j}')}
<p>따라서 ${T('\\partial L/\\partial z^{(l)}_j')} 만 알면 그 층의 모든 미분이 끝난다. 이 값을 ${T('\\delta^{(l)}_j')} 로 줄여 쓴다. 이것은 새로운 개념이 아니라 단지 위 편미분의 이름이다.</p>

<h4>5. 마지막 층의 ${T('\\delta')}</h4>
<p>${T('L')} 은 ${T('a^{(3)}_k')} 를 통해서만 ${T('z^{(3)}_k')} 에 의존하므로</p>
${D('\\delta^{(3)}_k=\\frac{\\partial L}{\\partial z^{(3)}_k}=\\frac{\\partial L}{\\partial a^{(3)}_k}\\cdot\\frac{\\partial a^{(3)}_k}{\\partial z^{(3)}_k}=\\left(a^{(3)}_k-y_k\\right)\\,a^{(3)}_k\\!\\left(1-a^{(3)}_k\\right)')}
<p>앞의 괄호는 ${T('L')} 을 ${T('a^{(3)}_k')} 로 미분한 것이고, 뒤는 3절에서 구한 ${T('\\sigma\'')} 이다.</p>

<h4>6. 앞 층으로 거슬러 올라가는 식</h4>
<p>${T('z^{(l)}_j')} 를 조금 바꾸면 ${T('a^{(l)}_j')} 가 바뀌고, 그것이 다음 층의 <em>모든</em> ${T('z^{(l+1)}_i')} 에 들어간다. 다변수 연쇄법칙은 그 모든 경로를 더하라고 말한다.</p>
${D('\\delta^{(l)}_j=\\frac{\\partial L}{\\partial z^{(l)}_j}=\\sum_{i=1}^{n_{l+1}}\\frac{\\partial L}{\\partial z^{(l+1)}_i}\\cdot\\frac{\\partial z^{(l+1)}_i}{\\partial z^{(l)}_j}')}
<p>그런데 ${T('z^{(l+1)}_i=\\sum_{m}W^{(l+1)}_{im}\\,\\sigma(z^{(l)}_m)+b^{(l+1)}_i')} 이므로 ${T('m=j')} 인 항만 남아</p>
${D('\\frac{\\partial z^{(l+1)}_i}{\\partial z^{(l)}_j}=W^{(l+1)}_{ij}\\,\\sigma\'\\!\\left(z^{(l)}_j\\right)=W^{(l+1)}_{ij}\\,a^{(l)}_j\\!\\left(1-a^{(l)}_j\\right)')}
<p>이를 대입하면 ${T('\\sigma\'')} 가 합 밖으로 나와</p>
${D('\\boxed{\\;\\delta^{(l)}_j=\\left(\\sum_{i=1}^{n_{l+1}}W^{(l+1)}_{ij}\\,\\delta^{(l+1)}_i\\right)a^{(l)}_j\\!\\left(1-a^{(l)}_j\\right)\\;}')}
<p>행렬로 쓰면 ${T('\\delta^{(l)}=\\left(W^{(l+1)}\\right)^{\\!\\top}\\delta^{(l+1)}\\odot a^{(l)}\\odot\\left(1-a^{(l)}\\right)')} 이다. 여기서 ${T('\\odot')} 는 같은 자리끼리의 곱이다.</p>
<div class="note">여기가 <strong>오차역전파</strong>의 전부다. 앞으로 갈 때는 ${T('W')} 를 곱했는데, 되돌아올 때는 ${T('W^{\\top}')} 를 곱한다. 가중치가 큰 길로 신호가 많이 갔으면, 책임도 그 길로 많이 돌아간다. 각 층마다 ${T('\\delta')} 를 한 번씩만 구하면 되므로, 가중치 하나하나를 따로 미분할 때보다 계산이 층 수에 비례하는 정도로 줄어든다.</div>

<h4>7. 평균 기울기와 갱신</h4>
<p>5절과 6절로 ${T('\\delta^{(3)},\\delta^{(2)},\\delta^{(1)}')} 을 차례로 얻고, 4절에 넣으면 표본 하나의 모든 미분이 나온다. ${T('N')} 개 표본에 대해 평균을 내고 반대 방향으로 ${T('\\eta')} 만큼 움직인다.</p>
${D('W^{(l)}_{ji}\\;\\leftarrow\\;W^{(l)}_{ji}-\\eta\\,\\frac{1}{N}\\sum_{n=1}^{N}\\delta^{(l,n)}_j\\,a^{(l-1,n)}_i,\\qquad b^{(l)}_j\\;\\leftarrow\\;b^{(l)}_j-\\eta\\,\\frac{1}{N}\\sum_{n=1}^{N}\\delta^{(l,n)}_j')}

<h4>8. 왜 이렇게 하면 손실이 줄어드는가</h4>
<p>모든 매개변수를 한 줄로 늘어놓은 것을 ${T('\\theta')} 라 하자. ${T('J')} 가 ${T('\\theta')} 근방에서 미분가능하므로 테일러 전개의 1차 근사는</p>
${D('J(\\theta-\\eta\\nabla J(\\theta))=J(\\theta)-\\eta\\,\\lVert\\nabla J(\\theta)\\rVert^{2}+O(\\eta^{2})')}
<p>이다. ${T('\\nabla J(\\theta)\\neq 0')} 이면 ${T('\\lVert\\nabla J\\rVert^{2}>0')} 이므로, ${T('\\eta')} 를 충분히 작게 잡으면 ${T('O(\\eta^{2})')} 항이 ${T('\\eta\\lVert\\nabla J\\rVert^{2}')} 보다 작아져 ${T('J')} 는 반드시 감소한다. 이것이 학습률을 작게 잡아야 하는 이유이자, 너무 작으면 느린 이유다.</p>
<p>다만 이 논증이 보장하는 것은 <em>감소</em>뿐이고 전체 최솟값에 도달한다는 보장은 아니다. ${T('J')} 는 ${T('\\theta')} 에 대해 볼록하지 않으므로 ${T('\\nabla J=0')} 인 다른 점에서 멈출 수 있다.</p>

<h4>9. 이 프로그램의 크기</h4>
<p>${T('W^{(1)}')} 은 ${T('24\\times320')}, ${T('W^{(2)}')} 은 ${T('24\\times24')}, ${T('W^{(3)}')} 은 ${T('10\\times24')}, 편향은 ${T('24+24+10')} 개다. 모두 더하면</p>
${D('24\\cdot320+24\\cdot24+10\\cdot24+24+24+10=7680+576+240+58=8554')}
<p>개의 수를 동시에 조절한다. 위의 갱신식이 이 8554개를 한 번에 조금씩 움직인다.</p>
`;

root.renderMath = function (scope) {
  if (typeof katex === 'undefined') return false;
  scope.querySelectorAll('[data-tex]').forEach(el => {
    if (el.dataset.done) return;
    try {
      katex.render(el.dataset.tex, el, { displayMode: el.dataset.d === '1', throwOnError: false });
      el.dataset.done = '1';
    } catch (e) { el.textContent = el.dataset.tex; }
  });
  return true;
};
})(window);
