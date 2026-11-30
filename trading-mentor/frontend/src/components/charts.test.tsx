import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarChart, LineChart, MultiLineChart } from './charts';

describe('charts', () => {
  it('render an accessible svg with one mark per data point', () => {
    const { container } = render(<LineChart title="Equity" points={[{ label: '01-05', value: 10 }, { label: '01-06', value: -5 }, { label: '01-07', value: 20 }]} />);
    expect(screen.getByRole('img', { name: 'Equity' })).toBeInTheDocument();
    expect(container.querySelectorAll('circle')).toHaveLength(3);
  });

  it('colours bars by sign', () => {
    const { container } = render(<BarChart title="Daily" points={[{ label: 'a', value: 5 }, { label: 'b', value: -5 }]} />);
    expect(container.querySelectorAll('rect.bar-pos')).toHaveLength(1);
    expect(container.querySelectorAll('rect.bar-neg')).toHaveLength(1);
  });

  it('handle a single point and empty data', () => {
    const { container, rerender } = render(<LineChart title="One" points={[{ label: 'x', value: 3 }]} />);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
    expect(container.innerHTML).not.toContain('NaN');
    rerender(<LineChart title="None" points={[]} />);
    expect(screen.getByText('Žádná data v tomto období.')).toBeInTheDocument();
  });

  it('draw every series of the multi-line chart with a legend', () => {
    render(<MultiLineChart title="Psych" labels={['a', 'b']} series={[{ name: 'Disciplína', color: '#000', values: [50, 60] }, { name: 'Trpělivost', color: '#111', values: [40, 45] }]} />);
    expect(screen.getByText('Disciplína')).toBeInTheDocument();
    expect(screen.getByText('Trpělivost')).toBeInTheDocument();
  });
});
